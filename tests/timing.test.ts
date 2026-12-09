import { describe, expect, it } from 'vitest';
import { attackTiming, currentActor, enemyAct, living, partyAct, startBattle, type DefenseRequest } from '../src/engine/combat/battle.js';
import { simulatedChase } from '../src/engine/combat/policies.js';
import { judgeTap, MAX_DIFFICULTY, timingFor } from '../src/engine/combat/timing.js';
import { applyAction, availableActions, makeChase } from '../src/engine/world/actions.js';
import type { PendingFight, WorldState } from '../src/engine/world/state.js';
import { makeContext, newRun } from '../src/sim/runner.js';

const ctx = makeContext('DF-7K2M-Q9XA');

function fight(over: Partial<PendingFight> = {}): PendingFight {
  return {
    id: 'test-fight',
    source: { kind: 'event', eventId: 'test' },
    enemyIds: ['drowned-thrall'],
    bossNpcIds: [],
    bossClassIds: [],
    tier: 0,
    decisive: false,
    regionId: ctx.seed.regions[0]!.id,
    ...over,
  };
}

describe('timing difficulty', () => {
  it('tightens with story progress, depth, bosses and quick foes', () => {
    const start = timingFor({ beatsDone: 0, tier: 0 });
    const later = timingFor({ beatsDone: 4, tier: 2 });
    const boss = timingFor({ beatsDone: 4, tier: 2, boss: true });
    const quick = timingFor({ beatsDone: 0, tier: 0, speed: 12 });
    expect(later.difficulty).toBeGreaterThan(start.difficulty);
    expect(boss.difficulty).toBeGreaterThan(later.difficulty);
    expect(quick.difficulty).toBeGreaterThan(start.difficulty);
    expect(later.windowScale).toBeLessThan(start.windowScale);
    expect(later.perfectShare).toBeLessThan(start.perfectShare);
    expect(later.travelScale).toBeLessThan(start.travelScale);
  });

  it('never closes the window', () => {
    const worst = timingFor({ beatsDone: 20, tier: 9, boss: true, speed: 20 });
    expect(worst.difficulty).toBe(MAX_DIFFICULTY);
    expect(worst.windowScale).toBeGreaterThan(0.6);
    expect(worst.perfectShare).toBeGreaterThan(0.15);
  });

  it('judges taps: perfect at the mark, good in the window, miss outside or none', () => {
    expect(judgeTap(0, 200, 1 / 3)).toBe('perfect');
    expect(judgeTap(60, 200, 1 / 3)).toBe('good');
    expect(judgeTap(-90, 200, 1 / 3)).toBe('good');
    expect(judgeTap(130, 200, 1 / 3)).toBe('miss');
    expect(judgeTap(null, 200, 1 / 3)).toBe('miss');
  });
});

describe('timed attacks', () => {
  function firstPartyTurn() {
    const state = newRun(ctx);
    const b = startBattle(ctx.seed, ctx.pack, state, fight());
    while (currentActor(b)!.side !== 'party') enemyAct(b, ctx.pack, () => 'dodged');
    const actor = currentActor(b)!;
    const skill = actor.skills.find((s) => s.cost === 0 && s.effects.some((e) => e.kind === 'damage') && s.target === 'enemy')!;
    const target = living(b, 'enemy')[0]!;
    return { b, actor, skill, target };
  }

  it('a miss deals nothing, a perfect tap hits harder than a good one', () => {
    const results: Record<string, number> = {};
    for (const strike of ['miss', 'good', 'perfect'] as const) {
      const { b, actor, skill, target } = firstPartyTurn();
      const before = target.hp;
      partyAct(b, { kind: 'skill', actorId: actor.id, skillId: skill.id, targetId: target.id, strike });
      results[strike] = before - target.hp;
    }
    expect(results.miss).toBe(0);
    expect(results.good).toBeGreaterThan(0);
    expect(results.perfect).toBeGreaterThan(results.good!);
  });

  it('bosses are harder to time than ordinary foes', () => {
    const { b, target } = firstPartyTurn();
    const plain = attackTiming(b, target.id);
    target.boss = true;
    expect(attackTiming(b, target.id).difficulty).toBeGreaterThan(plain.difficulty);
  });

  it('every enemy strike carries its timing', () => {
    const state = newRun(ctx);
    const b = startBattle(ctx.seed, ctx.pack, state, fight({ tier: 2 }));
    const seen: DefenseRequest[] = [];
    for (let i = 0; i < 6 && b.outcome === 'ongoing'; i++) {
      const a = currentActor(b)!;
      if (a.side === 'enemy') enemyAct(b, ctx.pack, (req) => (seen.push(req), 'dodged'));
      else partyAct(b, { kind: 'skill', actorId: a.id, skillId: a.skills[0]!.id, targetId: living(b, 'enemy')[0]!.id, strike: 'miss' });
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]!.timing.difficulty).toBeGreaterThan(0);
  });

  it('fleeing follows the chase', () => {
    for (const escaped of [true, false]) {
      const state = newRun(ctx);
      const b = startBattle(ctx.seed, ctx.pack, state, fight());
      while (currentActor(b)!.side !== 'party') enemyAct(b, ctx.pack, () => 'dodged');
      partyAct(b, { kind: 'flee', actorId: currentActor(b)!.id, escaped });
      expect(b.outcome === 'fled').toBe(escaped);
    }
  });
});

describe('chases', () => {
  function withEncounterChase(): WorldState {
    const state = newRun(ctx);
    state.encounters.push({ id: 'enc-test', regionId: state.location, spot: 'the old pier', enemyIds: ['drowned-thrall'], tier: 0, status: 'active', dynamic: false });
    state.pendingChase = makeChase(ctx, state, 'escape', { kind: 'encounter', encounterId: 'enc-test' }, state.location);
    return state;
  }

  it('blocks other actions until resolved', () => {
    const state = withEncounterChase();
    expect(availableActions(ctx, state)).toEqual([]);
    expect(() => applyAction(ctx, state, { type: 'rest' })).toThrow();
  });

  it('escaping an Encounter avoids it; getting caught starts the Fight', () => {
    const won = applyAction(ctx, withEncounterChase(), { type: 'resolve-chase', passed: 2 }).state;
    expect(won.pendingChase).toBeNull();
    expect(won.pendingFight).toBeNull();
    expect(won.encounters.find((e) => e.id === 'enc-test')!.status).toBe('avoided');

    const lost = applyAction(ctx, withEncounterChase(), { type: 'resolve-chase', passed: 1 }).state;
    expect(lost.pendingFight?.source).toEqual({ kind: 'encounter', encounterId: 'enc-test' });
  });

  it('catching a witness reveals a clue', () => {
    const state = newRun(ctx);
    state.pendingChase = makeChase(ctx, state, 'pursue', { kind: 'event', eventId: 'fleeing-witness', stakes: 'clue' }, state.location);
    const before = state.knownFacts.length;
    const won = applyAction(ctx, state, { type: 'resolve-chase', passed: 3 }).state;
    expect(won.knownFacts.length).toBe(before + 1);
    const lost = applyAction(ctx, state, { type: 'resolve-chase', passed: 0 }).state;
    expect(lost.knownFacts.length).toBe(before);
  });

  it('rejects impossible results', () => {
    expect(() => applyAction(ctx, withEncounterChase(), { type: 'resolve-chase', passed: 4 })).toThrow();
  });

  it('simulated chases get harder later in the Run', () => {
    const state = newRun(ctx);
    const early = makeChase(ctx, state, 'escape', { kind: 'encounter', encounterId: 'x' }, state.location);
    const late = { ...early, beatsDone: 6, tier: 3 };
    let e = 0;
    let l = 0;
    for (let i = 0; i < 300; i++) {
      e += simulatedChase(0.55, { ...early, id: `c${i}` }, 'k');
      l += simulatedChase(0.55, { ...late, id: `c${i}` }, 'k');
    }
    expect(l).toBeLessThan(e);
  });
});
