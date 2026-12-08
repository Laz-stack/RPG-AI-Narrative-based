import { describe, expect, it } from 'vitest';
import {
  combatant,
  currentActor,
  enemyAct,
  living,
  partyAct,
  runBattle,
  startBattle,
  type DefenseResolver,
} from '../src/engine/combat/battle.js';
import { alwaysHit, battleToFightResult, botPartyPolicy, simulatedDefense } from '../src/engine/combat/policies.js';
import type { PendingFight } from '../src/engine/world/state.js';
import { makeContext, newRun } from '../src/sim/runner.js';

const ctx = makeContext('DF-7K2M-Q9XA');

function fight(over: Partial<PendingFight> = {}): PendingFight {
  return {
    id: 'test-fight',
    source: { kind: 'event', eventId: 'test' },
    enemyIds: ['drowned-thrall', 'cult-zealot'],
    bossNpcIds: [],
    bossClassIds: [],
    tier: 0,
    decisive: false,
    regionId: ctx.seed.regions[0]!.id,
    ...over,
  };
}

describe('battle', () => {
  it('runs to a result and is reproducible', () => {
    const state = newRun(ctx);
    const a = runBattle(startBattle(ctx.seed, ctx.pack, state, fight()), ctx.pack, botPartyPolicy, simulatedDefense(0.5, { key: 'x' }));
    const b = runBattle(startBattle(ctx.seed, ctx.pack, state, fight()), ctx.pack, botPartyPolicy, simulatedDefense(0.5, { key: 'x' }));
    expect(a.outcome).not.toBe('ongoing');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('dodged strikes deal no damage, hits do', () => {
    const state = newRun(ctx);
    const dodgeAll: DefenseResolver = () => 'dodged';
    const b1 = startBattle(ctx.seed, ctx.pack, state, fight({ enemyIds: ['drowned-thrall'] }));
    const b2 = startBattle(ctx.seed, ctx.pack, state, fight({ enemyIds: ['drowned-thrall'] }));
    // Make the enemy act first in both.
    for (const b of [b1, b2]) {
      combatant(b, 'enemy-1').speed = 99;
      b.order = ['enemy-1', 'player'];
    }
    enemyAct(b1, ctx.pack, dodgeAll);
    enemyAct(b2, ctx.pack, alwaysHit);
    expect(combatant(b1, 'player').hp).toBe(combatant(b1, 'player').maxHp);
    expect(combatant(b2, 'player').hp).toBeLessThan(combatant(b2, 'player').maxHp);
  });

  it('a parry counters the attacker', () => {
    const state = newRun(ctx);
    const b = startBattle(ctx.seed, ctx.pack, state, fight({ enemyIds: ['drowned-thrall'] }));
    b.order = ['enemy-1', 'player'];
    const before = combatant(b, 'enemy-1').hp;
    enemyAct(b, ctx.pack, () => 'parried');
    expect(combatant(b, 'enemy-1').hp).toBeLessThan(before);
    expect(b.parries).toBeGreaterThan(0);
  });

  it('better timing wins more often', () => {
    const state = newRun(ctx);
    const wins = (skill: number) => {
      let w = 0;
      for (let i = 0; i < 60; i++) {
        state.clock.minutes = i;
        const b = startBattle(ctx.seed, ctx.pack, state, fight({ enemyIds: ['cult-zealot', 'crown-soldier'], tier: 1 }));
        runBattle(b, ctx.pack, botPartyPolicy, simulatedDefense(skill, { key: `t${i}` }));
        if (b.outcome === 'won') w++;
      }
      return w;
    };
    expect(wins(0.9)).toBeGreaterThan(wins(0.1));
  });

  it('refuses to flee a decisive Fight and refuses out-of-turn actions', () => {
    const state = newRun(ctx);
    const b = startBattle(ctx.seed, ctx.pack, state, fight({ decisive: true, enemyIds: ['drowned-thrall'] }));
    b.order = ['player', 'enemy-1'];
    expect(() => partyAct(b, { kind: 'flee', actorId: 'player' })).toThrow(/no running/);
    expect(() => partyAct(b, { kind: 'flee', actorId: 'npc-2' })).toThrow(/turn/);
  });

  it('boss Fights include the boss and end', () => {
    const state = newRun(ctx);
    const b = startBattle(ctx.seed, ctx.pack, state, fight({
      enemyIds: [],
      bossNpcIds: [ctx.seed.antagonist.npcId],
      bossClassIds: [ctx.seed.antagonist.classId],
      decisive: true,
    }));
    expect(living(b, 'enemy').some((c) => c.boss)).toBe(true);
    runBattle(b, ctx.pack, botPartyPolicy, simulatedDefense(0.6, { key: 'boss' }));
    expect(['won', 'lost']).toContain(b.outcome);
    const result = battleToFightResult(b);
    expect(result.minutes).toBeGreaterThan(0.5);
    expect(result.minutes).toBeLessThan(10);
    expect(currentActor(b)).toBeNull();
  });
});
