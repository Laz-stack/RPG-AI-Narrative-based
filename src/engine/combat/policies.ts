/**
 * Stand-ins for the player during Fights: a party policy that picks sensible
 * skills, and a simulated Defense result for the console (until the real-time
 * dodge and parry layer exists).
 */
import { Rng } from '../rng.js';
import type { FightResult } from '../world/actions.js';
import type { PendingChase } from '../world/state.js';
import { timingFor } from './timing.js';
import type { Battle, Combatant, DefenseResolver, PartyChoice, PartyPolicy } from './battle.js';
import { affordableSkills, battleMinutes, living } from './battle.js';

/**
 * Simulated Defense result.
 * `skill` is how good the player is at timing (0 = never, 1 = perfect).
 * `assist` widens the windows, as the accessibility option will.
 */
export function simulatedDefense(skill: number, opts: { assist?: boolean; key?: string } = {}): DefenseResolver {
  const rng = new Rng(`defense/${opts.key ?? 'default'}/${skill}/${opts.assist ? 'assist' : ''}`);
  return ({ pattern, timing }) => {
    const effective = Math.min(1, skill + (opts.assist ? 0.3 : 0));
    // Later strikes are harder: the window narrows and the perfect zone narrows faster.
    const success = effective * (1 - pattern.difficulty) * timing.windowScale;
    const roll = rng.next();
    if (roll < success * 0.35 * (1 - 0.5 * timing.difficulty)) return 'parried';
    if (roll < success) return 'dodged';
    return 'hit';
  };
}

export const alwaysHit: DefenseResolver = () => 'hit';

/** Simulated chase: how many taps a player of this timing skill lands. */
export function simulatedChase(skill: number, chase: PendingChase, key: string): number {
  const rng = new Rng(`chase/${key}/${chase.id}/${skill}`);
  const timing = timingFor({ beatsDone: chase.beatsDone, tier: chase.tier });
  const p = Math.min(0.95, 0.2 + skill * timing.windowScale);
  let passed = 0;
  for (let i = 0; i < chase.steps; i++) if (rng.chance(p)) passed += 1;
  return passed;
}

/** A reasonable party member: heal when someone is low, area attacks on groups, big hits otherwise. */
export const botPartyPolicy: PartyPolicy = (b: Battle, actor: Combatant): PartyChoice => {
  const skills = affordableSkills(actor);
  const enemies = living(b, 'enemy');
  const friends = living(b, 'party');
  const has = (s: (typeof skills)[number], kind: string) => s.effects.some((e) => e.kind === kind);
  const lowest = [...friends].sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0]!;

  if (lowest.hp / lowest.maxHp < 0.4) {
    const heal = skills.find((s) => has(s, 'heal') && s.target !== 'self');
    if (heal) return { kind: 'skill', actorId: actor.id, skillId: heal.id, targetId: lowest.id };
  }
  const damaging = skills.filter((s) => has(s, 'damage'));
  const area = damaging.filter((s) => s.target === 'all-enemies');
  if (enemies.length >= 2 && area.length) {
    const best = area.sort((x, y) => y.cost - x.cost)[0]!;
    return { kind: 'skill', actorId: actor.id, skillId: best.id, targetId: null };
  }
  const guard = skills.find((s) => has(s, 'guard') && s.target === 'all-allies');
  if (guard && friends.some((f) => f.guard === 0) && enemies.some((e) => e.boss) && b.round % 3 === 1) {
    return { kind: 'skill', actorId: actor.id, skillId: guard.id, targetId: null };
  }
  const target = [...enemies].sort((x, y) => Number(y.boss) - Number(x.boss) || x.hp - y.hp)[0]!;
  const single = damaging.filter((s) => s.target === 'enemy').sort((x, y) => power(y) - power(x));
  const pick = single[0] ?? damaging[0] ?? skills[0] ?? actor.skills[0]!;
  return { kind: 'skill', actorId: actor.id, skillId: pick.id, targetId: target.id };
};

function power(s: { effects: { kind: string; power?: number }[] }): number {
  return s.effects.reduce((sum, e) => sum + (e.kind === 'damage' ? (e.power ?? 0) : 0), 0);
}

export function battleToFightResult(b: Battle): FightResult {
  if (b.outcome === 'ongoing') throw new Error('Battle not finished');
  return {
    outcome: b.outcome,
    minutes: battleMinutes(b),
    party: b.combatants
      .filter((c) => c.side === 'party')
      .map((c) => ({ id: c.id, hp: c.hp, resource: c.resource })),
  };
}
