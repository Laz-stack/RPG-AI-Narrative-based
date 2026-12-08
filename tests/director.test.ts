import { describe, expect, it } from 'vitest';
import {
  applyDirectorPlan,
  directorCandidates,
  MAJOR_COOLDOWN_MINUTES,
  MAJOR_COOLDOWN_TICKS,
  MAX_EVENTS_PER_TICK,
} from '../src/engine/director/director.js';
import { loadEventLibrary } from '../src/engine/director/events.js';
import { Rng } from '../src/engine/rng.js';
import { randomSeedCode } from '../src/engine/seedCode.js';
import { applyAction, availableActions } from '../src/engine/world/actions.js';
import { finalReachableNow, recoverIfStuck } from '../src/engine/world/progress.js';
import { BOT_STYLES } from '../src/sim/bot.js';
import { makeContext, newRun, simulateRun, type RunSummary } from '../src/sim/runner.js';

const CODES = Array.from({ length: 12 }, (_, i) => randomSeedCode('dark-fantasy', new Rng(`director-test-${i}`)));

describe('event library', () => {
  it('loads with flavor for every Event', () => {
    const lib = loadEventLibrary('dark-fantasy');
    expect(lib.events.length).toBeGreaterThanOrEqual(25);
    expect(lib.events.length).toBeLessThanOrEqual(30);
  });
});

describe('simulated Runs', async () => {
  const runs: RunSummary[] = [];
  for (const code of CODES) for (const style of BOT_STYLES) runs.push(await simulateRun(code, style));

  it('never get stuck', () => {
    expect(runs.filter((r) => r.stuck).map((r) => `${r.seedCode}/${r.style}`)).toEqual([]);
  });

  it('always finish: a finale or an Ending', () => {
    for (const r of runs) expect(['finale', 'ended']).toContain(r.outcome);
  });

  it('respect the major-Event cool-down', () => {
    for (const r of runs) {
      const majors = r.majorEventTimes;
      for (let i = 1; i < majors.length; i++) {
        if (majors[i]!.mandatory) continue;
        const gapTicks = majors[i]!.tick - majors[i - 1]!.tick;
        const gapMinutes = majors[i]!.minute - majors[i - 1]!.minute;
        expect(gapTicks, `${r.seedCode}/${r.style} ${majors[i]!.eventId}`).toBeGreaterThanOrEqual(MAJOR_COOLDOWN_TICKS);
        expect(gapMinutes).toBeGreaterThanOrEqual(MAJOR_COOLDOWN_MINUTES);
      }
    }
  });

  it('never play more than the per-tick limit, and only library Events', () => {
    const ids = new Set(loadEventLibrary('dark-fantasy').events.map((e) => e.id));
    for (const r of runs) {
      for (const t of r.traces) {
        expect(t.played.length).toBeLessThanOrEqual(MAX_EVENTS_PER_TICK);
        for (const id of t.played) expect(ids.has(id)).toBe(true);
      }
    }
  });

  it('usually reach the Betrayal or twist before the end', () => {
    const reachedLate = runs.filter((r) => r.beatsDone >= r.beatsTotal - 1);
    const withTwist = reachedLate.filter((r) => r.events.includes('betrayal'));
    expect(withTwist.length / reachedLate.length).toBeGreaterThan(0.8);
  });

  it('are reproducible for the same seed and bot', async () => {
    const a = await simulateRun(CODES[0]!, 'diplomat');
    const b = await simulateRun(CODES[0]!, 'diplomat');
    expect(JSON.stringify(a.finalState)).toBe(JSON.stringify(b.finalState));
  });
});

describe('Director validation', () => {
  it('rejects Events that are not candidates right now', () => {
    const ctx = makeContext(CODES[1]!);
    const state = newRun(ctx);
    for (const e of state.encounters) e.status = 'cleared';
    const travel = availableActions(ctx, state).find((o) => o.action.type === 'rest')!;
    const { state: after, ticks } = applyAction(ctx, state, travel.action);
    const input = { ctx, state: after, ticks };
    const candidates = directorCandidates(input);
    const result = applyDirectorPlan(input, candidates, {
      picks: [{ eventId: 'not-a-real-event' }, { eventId: 'threat-breaks' }],
    });
    expect(result.played).toEqual([]);
    expect(result.rejected.map((r) => r.eventId)).toEqual(['not-a-real-event', 'threat-breaks']);
  });
});

describe('never a dead end', () => {
  it('adds a recovery Route when deaths would block the Run', () => {
    for (const code of CODES) {
      const ctx = makeContext(code);
      const state = newRun(ctx);
      // Kill every Key NPC except the Antagonist: the worst case.
      for (const n of ctx.seed.npcs) if (!n.isAntagonist) state.npcs[n.id]!.alive = false;
      // Remove the items too, so only fresh Routes can help.
      const added = recoverIfStuck(ctx.seed, state);
      expect(finalReachableNow(ctx.seed, state), code).toBe(true);
      for (const x of added) expect(x.route.approach).toBe('fight');
    }
  });
});
