import { describe, expect, it } from 'vitest';
import { composeEpilogue, finaleOptions, loadEndings } from '../src/engine/endings.js';
import { Rng } from '../src/engine/rng.js';
import { randomSeedCode } from '../src/engine/seedCode.js';
import { applyAction } from '../src/engine/world/actions.js';
import type { WorldState } from '../src/engine/world/state.js';
import { makeContext, newRun, simulateRun } from '../src/sim/runner.js';
import { settleFinaleForBot } from '../src/sim/resolvers.js';

const table = loadEndings('dark-fantasy');
const CODES = Array.from({ length: 10 }, (_, i) => randomSeedCode('dark-fantasy', new Rng(`endings-test-${i}`)));

/** A Run moved straight to the finale, with a ledger the test can shape. */
function atFinale(code: string, finale: 'fight' | 'prepared' | 'ritual' | 'confront', tweak?: (s: WorldState) => void) {
  const ctx = makeContext(code);
  const state = newRun(ctx);
  const final = ctx.seed.beats.find((b) => b.final)!;
  const route = final.routes.find((r) => r.finale === finale) ?? final.routes[0]!;
  state.status = { kind: 'finale', routeId: route.id, finale: route.finale ?? finale };
  state.ledger.finaleRoute = route.finale ?? finale;
  tweak?.(state);
  return { ctx, state };
}

describe('ending table', () => {
  it('loads with both bad Endings and at least four good ones', () => {
    expect(table.endings.filter((e) => e.bad).map((e) => e.id).sort()).toEqual(['fallen-at-the-end', 'worn-down']);
    expect(table.endings.filter((e) => !e.bad).length).toBeGreaterThanOrEqual(4);
  });
});

describe('finale options', () => {
  it('offers two or three good Endings at a choice finale', () => {
    for (const code of CODES) {
      const { ctx, state } = atFinale(code, 'prepared');
      const options = finaleOptions(ctx, state, table);
      expect(options.automatic).toBe(false);
      expect(options.endings.length).toBeGreaterThanOrEqual(2);
      expect(options.endings.length).toBeLessThanOrEqual(3);
      for (const e of options.endings) expect(table.endings.find((t) => t.id === e.id)!.bad).toBe(false);
    }
  });

  it('narrows the Endings from how the Run was played', () => {
    const clean = atFinale(CODES[0]!, 'prepared', (s) => {
      s.allies = ['a', 'b'];
      s.ledger.peakPressure = 3;
    });
    expect(finaleOptions(clean.ctx, clean.state, table).endings.map((e) => e.id)).toContain('tide-turned');
    const desperate = atFinale(CODES[0]!, 'prepared', (s) => {
      s.ledger.peakPressure = 9;
      s.ledger.deaths = ['x'];
    });
    const ids = finaleOptions(desperate.ctx, desperate.state, table).endings.map((e) => e.id);
    expect(ids).not.toContain('tide-turned');
    expect(ids).toContain('last-ships');
  });

  it('picks the Ending without a choice after a pure battle finale', () => {
    const code = CODES.find((c) => makeContext(c).seed.finale.type === 'battle');
    if (!code) return;
    const { ctx, state } = atFinale(code, 'fight');
    const options = finaleOptions(ctx, state, table);
    expect(options.automatic).toBe(true);
    expect(options.endings).toHaveLength(1);
  });

  it('refuses an Ending that was not offered, and bad Endings by choice', () => {
    const { ctx, state } = atFinale(CODES[1]!, 'prepared', (s) => (s.ledger.peakPressure = 9));
    expect(() => applyAction(ctx, state, { type: 'choose-ending', endingId: 'fallen-at-the-end' })).toThrow();
    expect(() => applyAction(ctx, state, { type: 'choose-ending', endingId: 'tide-turned' })).toThrow();
  });
});

describe('epilogue', () => {
  it('tells the Ending, the method and the cost', () => {
    const { ctx, state } = atFinale(CODES[2]!, 'fight');
    state.ledger.deaths = [ctx.seed.npcs[2]!.id];
    const pick = finaleOptions(ctx, state, table).endings[0]!.id;
    const ended = applyAction(ctx, state, { type: 'choose-ending', endingId: pick }).state;
    expect(ended.status).toEqual({ kind: 'ended', endingId: pick });
    const lines = composeEpilogue(ctx, ended, table);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.join(' ')).not.toMatch(/\{\w+\}/);
    expect(ended.journal.slice(-lines.length).map((j) => j.text)).toEqual(lines);
  });
});

describe('bots across seeds', () => {
  it('reach at least four distinct Endings', async () => {
    const endings = new Set<string>();
    for (const code of CODES) {
      for (const style of ['fighter', 'diplomat', 'sneak', 'pacifist'] as const) {
        const run = await simulateRun(code, style, { settleFinale: settleFinaleForBot(style) });
        expect(run.outcome).toBe('ended');
        endings.add(run.endingId!);
      }
    }
    expect(endings.size).toBeGreaterThanOrEqual(4);
  });
});
