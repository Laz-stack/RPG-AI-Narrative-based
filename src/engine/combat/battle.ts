/**
 * Turn-based combat core.
 *
 * A Battle is plain data. Turn order is by speed each round. Party members act
 * by choosing a skill (or fleeing); enemies act by choosing a move, and each
 * strike of an enemy attack is answered by a Defense result: hit, dodged or
 * parried. Where that result comes from is not this file's business: the
 * console simulates it, and the later real-time layer will supply it from the
 * player's timing.
 */
import type { GenrePack } from '../content/loader.js';
import type { AttackPattern, Skill } from '../content/schema.js';
import { Rng } from '../rng.js';
import type { RunSeed } from '../runSeed.js';
import type { PendingFight, WorldState } from '../world/state.js';
import { BOSS, enemyAttackScale, enemyScale, levelFromBeats, scaledClassStats } from './stats.js';
import { CRIT_MULTIPLIER, timingFor, type TapResult, type Timing } from './timing.js';

export type DefenseResult = 'hit' | 'dodged' | 'parried';

export interface DefenseRequest {
  pattern: AttackPattern;
  attackerId: string;
  defenderId: string;
  strike: number;
  /** How hard this strike is to time, from the story so far and the attacker. */
  timing: Timing;
}

/** Supplies a Defense result for each strike of an enemy attack. */
export type DefenseResolver = (req: DefenseRequest) => DefenseResult;

export interface Combatant {
  id: string;
  name: string;
  side: 'party' | 'enemy';
  hp: number;
  maxHp: number;
  resource: number;
  maxResource: number;
  attack: number;
  defense: number;
  speed: number;
  /** Party members and bosses act with skills. */
  skills: Skill[];
  /** Ordinary enemies act with moves. */
  moves: { name: string; pattern: string; power: number; stun?: number }[];
  /** Attack patterns a boss uses for its damaging skills. */
  patterns: string[];
  guard: number;
  weaken: number;
  stunned: boolean;
  boss: boolean;
}

export type PartyChoice =
  /**
   * `strike` is the player's timing on a damaging skill: perfect is a
   * critical hit, miss deals nothing. Left out (bots, companions) it is good.
   */
  | { kind: 'skill'; actorId: string; skillId: string; targetId: string | null; strike?: TapResult }
  /** `escaped` is the outcome of the chase; left out, the old odds decide. */
  | { kind: 'flee'; actorId: string; escaped?: boolean };

export interface BattleLogEntry {
  round: number;
  text: string;
}

export interface Battle {
  id: string;
  round: number;
  /** Ids in acting order for the current round. */
  order: string[];
  turnIndex: number;
  combatants: Combatant[];
  decisive: boolean;
  outcome: 'ongoing' | 'won' | 'lost' | 'fled';
  /** Estimated real play seconds, for pacing. */
  seconds: number;
  parries: number;
  dodges: number;
  hits: number;
  crits: number;
  misses: number;
  /** Story progress and depth when the Fight began; they set timing difficulty. */
  beatsDone: number;
  tier: number;
  log: BattleLogEntry[];
  rngKey: string;
  rngCount: number;
}

export const MAX_ROUNDS = 25;

/** Seconds of real play each part of a Fight takes (menus, animations). */
const SECONDS = { intro: 12, partyTurn: 6, enemyTurn: 4, strike: 1.2, outro: 6 } as const;

function rngFor(b: Battle): Rng {
  b.rngCount += 1;
  return new Rng(`${b.rngKey}/${b.rngCount}`);
}

// ---------------------------------------------------------------------------
// Setup

export function startBattle(
  seed: RunSeed,
  pack: GenrePack,
  state: WorldState,
  fight: PendingFight,
): Battle {
  const level = levelFromBeats(state.beats.length);
  const combatants: Combatant[] = [];

  for (const m of state.party) {
    const cls = pack.classes.find((c) => c.id === m.classId)!;
    const s = scaledClassStats(cls, level);
    const name = m.id === 'player' ? 'You' : (seed.npcs.find((n) => n.id === m.id)?.name ?? m.id);
    combatants.push({
      id: m.id,
      name: `${name} (${cls.name})`,
      side: 'party',
      hp: Math.max(1, m.hp),
      maxHp: m.maxHp,
      resource: m.resource,
      maxResource: m.maxResource,
      attack: s.attack,
      defense: s.defense,
      speed: s.speed,
      skills: cls.skills,
      moves: [],
      patterns: cls.patterns,
      guard: 0,
      weaken: 0,
      stunned: false,
      boss: false,
    });
  }

  const scale = enemyScale(fight.tier);
  const attackScale = enemyAttackScale(fight.tier);
  fight.enemyIds.forEach((enemyId, i) => {
    const e = pack.enemies.find((x) => x.id === enemyId)!;
    combatants.push({
      id: `enemy-${i + 1}`,
      name: fight.enemyIds.length > 1 ? `${e.name} ${String.fromCharCode(65 + i)}` : e.name,
      side: 'enemy',
      hp: Math.round(e.stats.hp * scale),
      maxHp: Math.round(e.stats.hp * scale),
      resource: 0,
      maxResource: 0,
      attack: Math.round(e.stats.attack * attackScale),
      defense: Math.round(e.stats.defense * (1 + 0.1 * fight.tier)),
      speed: e.stats.speed,
      skills: [],
      moves: e.moves,
      patterns: [],
      guard: 0,
      weaken: 0,
      stunned: false,
      boss: false,
    });
  });

  fight.bossNpcIds.forEach((npcId, i) => {
    const npc = seed.npcs.find((n) => n.id === npcId)!;
    const classId = fight.bossClassIds[i] ?? npc.classId ?? seed.antagonist.classId;
    const cls = pack.classes.find((c) => c.id === classId)!;
    const title = npc.trueForm && classId === npc.trueForm.classId ? npc.trueForm.title : cls.name;
    // Playable classes fighting as a boss (a betrayer with no True form) get boss-sized health.
    const hpMultiplier = cls.playable ? 1.8 : 1;
    const bossHp = Math.round(
      cls.stats.hp * hpMultiplier * BOSS.hpPerLevel(level) * BOSS.hpPerTier(fight.tier) * BOSS.hpPerPartySize(state.party.length),
    );
    combatants.push({
      id: `boss-${i + 1}`,
      name: `${npc.name}, ${title}`,
      side: 'enemy',
      hp: bossHp,
      maxHp: bossHp,
      resource: cls.stats.resource,
      maxResource: cls.stats.resource,
      attack: Math.round(cls.stats.attack * BOSS.attackPerLevel(level) * BOSS.attackPerTier(fight.tier)),
      defense: cls.stats.defense,
      speed: cls.stats.speed,
      skills: cls.skills,
      moves: [],
      patterns: cls.patterns,
      guard: 0,
      weaken: 0,
      stunned: false,
      boss: true,
    });
  });

  const battle: Battle = {
    id: fight.id,
    round: 0,
    order: [],
    turnIndex: 0,
    combatants,
    decisive: fight.decisive,
    outcome: 'ongoing',
    seconds: SECONDS.intro,
    parries: 0,
    dodges: 0,
    hits: 0,
    crits: 0,
    misses: 0,
    beatsDone: state.beats.length,
    tier: fight.tier,
    log: [],
    rngKey: `${state.seedCode}/battle/${fight.id}/${state.clock.minutes}`,
    rngCount: 0,
  };
  nextRound(battle);
  return battle;
}

function nextRound(b: Battle): void {
  b.round += 1;
  const alive = b.combatants.filter((c) => c.hp > 0);
  b.order = alive.sort((x, y) => y.speed - x.speed || x.id.localeCompare(y.id)).map((c) => c.id);
  b.turnIndex = 0;
}

// ---------------------------------------------------------------------------
// Queries

export function combatant(b: Battle, id: string): Combatant {
  const c = b.combatants.find((x) => x.id === id);
  if (!c) throw new Error(`No combatant ${id}`);
  return c;
}

export function living(b: Battle, side: 'party' | 'enemy'): Combatant[] {
  return b.combatants.filter((c) => c.side === side && c.hp > 0);
}

/** Who acts next, skipping the fallen. Null when the Battle is over. */
export function currentActor(b: Battle): Combatant | null {
  if (b.outcome !== 'ongoing') return null;
  while (b.turnIndex < b.order.length) {
    const c = combatant(b, b.order[b.turnIndex]!);
    if (c.hp > 0) return c;
    b.turnIndex += 1;
  }
  nextRound(b);
  return currentActor(b);
}

/** Timing for strikes from `attacker`, or for the party's attacks on `target`. */
export function timingAgainst(b: Battle, foe: Combatant): Timing {
  return timingFor({ beatsDone: b.beatsDone, tier: b.tier, boss: foe.boss, speed: foe.speed });
}

/** Timing for the party's attack on a target (or the toughest foe, for area skills). */
export function attackTiming(b: Battle, targetId: string | null): Timing {
  const foes = living(b, 'enemy');
  const target = foes.find((c) => c.id === targetId) ?? [...foes].sort((x, y) => Number(y.boss) - Number(x.boss) || y.speed - x.speed)[0];
  return target ? timingAgainst(b, target) : timingFor({ beatsDone: b.beatsDone, tier: b.tier });
}

export function affordableSkills(c: Combatant): Skill[] {
  return c.skills.filter((s) => s.cost <= c.resource);
}

export function validTargets(b: Battle, actor: Combatant, skill: Skill): Combatant[] {
  const foes = living(b, actor.side === 'party' ? 'enemy' : 'party');
  const friends = living(b, actor.side);
  switch (skill.target) {
    case 'enemy':
      return foes;
    case 'ally':
      return friends;
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// Acting

export function partyAct(b: Battle, choice: PartyChoice): void {
  const actor = currentActor(b);
  if (!actor || actor.side !== 'party' || actor.id !== choice.actorId) {
    throw new Error(`It is not ${choice.actorId}'s turn`);
  }
  if (actor.stunned) {
    actor.stunned = false;
    say(b, `${actor.name} is stunned and loses the turn.`);
    endTurn(b, actor, SECONDS.partyTurn / 2);
    return;
  }
  if (choice.kind === 'flee') {
    if (b.decisive) throw new Error('There is no running from this Fight');
    const escaped = choice.escaped ?? rngFor(b).chance(0.6);
    if (escaped) {
      b.outcome = 'fled';
      say(b, 'The party breaks away.');
      b.seconds += SECONDS.outro;
      return;
    }
    say(b, `${actor.name} tries to break away, but the enemy cuts them off.`);
    endTurn(b, actor, SECONDS.partyTurn);
    return;
  }
  const skill = actor.skills.find((s) => s.id === choice.skillId);
  if (!skill) throw new Error(`${actor.name} has no skill ${choice.skillId}`);
  if (skill.cost > actor.resource) throw new Error(`${actor.name} cannot afford ${skill.name}`);
  useSkill(b, actor, skill, choice.targetId, choice.strike);
  // A little resource back each turn, so skills come back into reach.
  actor.resource = Math.min(actor.maxResource, actor.resource + 1);
  endTurn(b, actor, SECONDS.partyTurn);
}

/** The current actor is an enemy: it chooses and attacks. */
export function enemyAct(b: Battle, pack: GenrePack, defend: DefenseResolver): void {
  const actor = currentActor(b);
  if (!actor || actor.side !== 'enemy') throw new Error('Not an enemy turn');
  if (actor.stunned) {
    actor.stunned = false;
    say(b, `${actor.name} is stunned.`);
    endTurn(b, actor, SECONDS.enemyTurn / 2);
    return;
  }
  const rng = rngFor(b);
  const party = living(b, 'party');

  if (actor.boss) {
    // Bosses heal when hurt, guard sometimes, otherwise hit hard.
    const affordable = affordableSkills(actor);
    const heal = affordable.find((s) => s.effects.some((e) => e.kind === 'heal'));
    const damaging = affordable.filter((s) => s.effects.some((e) => e.kind === 'damage'));
    let skill: Skill | undefined;
    if (heal && actor.hp < actor.maxHp * 0.35 && rng.chance(0.6)) skill = heal;
    else if (damaging.length) skill = rng.chance(0.65) ? damaging.sort((a, x) => x.cost - a.cost)[0] : rng.pick(damaging);
    skill ??= rng.pick(affordable.length ? affordable : actor.skills.filter((s) => s.cost === 0));
    if (skill.effects.some((e) => e.kind === 'damage')) {
      const patternId = rng.pick(actor.patterns);
      const pattern = pack.attackPatterns.find((p) => p.id === patternId)!;
      const targets = skill.target === 'all-enemies' || pattern.hitsParty ? party : [rng.pick(party)];
      const power = skill.effects.find((e) => e.kind === 'damage')!.power as number;
      say(b, `${actor.name} uses ${skill.name} (${pattern.name}).`);
      for (const t of targets) strikeWithPattern(b, actor, t, pattern, power, 0, defend);
      for (const e of skill.effects) {
        if (e.kind === 'weaken') for (const t of targets) if (t.hp > 0) t.weaken = Math.max(t.weaken, e.turns);
        if (e.kind === 'stun') for (const t of targets) if (t.hp > 0 && rng.chance(e.chance)) t.stunned = true;
      }
      actor.resource -= skill.cost;
    } else {
      useSkill(b, actor, skill, skill.target === 'enemy' ? rng.pick(party).id : actor.id);
    }
    actor.resource = Math.min(actor.maxResource, actor.resource + 2);
    endTurn(b, actor, SECONDS.enemyTurn + 1);
    return;
  }

  const move = rng.pick(actor.moves);
  const pattern = pack.attackPatterns.find((p) => p.id === move.pattern)!;
  const targets = pattern.hitsParty ? party : [rng.pick(party)];
  say(b, `${actor.name} uses ${move.name} (${pattern.name}).`);
  for (const t of targets) strikeWithPattern(b, actor, t, pattern, move.power, move.stun ?? 0, defend);
  endTurn(b, actor, SECONDS.enemyTurn);
}

function strikeWithPattern(
  b: Battle,
  attacker: Combatant,
  target: Combatant,
  pattern: AttackPattern,
  power: number,
  stunChance: number,
  defend: DefenseResolver,
): void {
  const perStrike = (power * 1.1) / pattern.strikes;
  let landed = 0;
  for (let i = 0; i < pattern.strikes && target.hp > 0; i++) {
    b.seconds += SECONDS.strike;
    const result = defend({ pattern, attackerId: attacker.id, defenderId: target.id, strike: i, timing: timingAgainst(b, attacker) });
    if (result === 'parried') {
      b.parries += 1;
      const counter = Math.max(1, Math.round(target.attack * 0.5));
      attacker.hp = Math.max(0, attacker.hp - counter);
      target.resource = Math.min(target.maxResource, target.resource + 1);
      say(b, `  ${target.name} parries and counters for ${counter}.`);
      continue;
    }
    if (result === 'dodged') {
      b.dodges += 1;
      say(b, `  ${target.name} dodges.`);
      continue;
    }
    b.hits += 1;
    const dealt = damage(attacker, target, perStrike, rngFor(b));
    target.hp = Math.max(0, target.hp - dealt);
    landed += dealt;
  }
  if (landed) say(b, `  ${target.name} takes ${landed}${target.hp === 0 ? ' and falls' : ''}.`);
  if (landed && stunChance > 0 && target.hp > 0 && rngFor(b).chance(stunChance)) {
    target.stunned = true;
    say(b, `  ${target.name} is stunned.`);
  }
  checkEnd(b);
}

/** Global damage dials: how hard each side hits. Tuned with `npm run combat-bot`. */
export const DAMAGE = { party: 1.35, enemy: 1.7, boss: 1.1 };

function damage(attacker: Combatant, target: Combatant, power: number, rng: Rng): number {
  const dial = attacker.side === 'party' ? DAMAGE.party : attacker.boss ? DAMAGE.boss : DAMAGE.enemy;
  let raw = attacker.attack * power * dial;
  if (attacker.weaken > 0) raw *= 0.75;
  let dealt = raw - target.defense * 0.6;
  if (target.guard > 0) dealt *= 0.5;
  dealt *= 0.9 + rng.next() * 0.2;
  return Math.max(1, Math.round(dealt));
}

function useSkill(b: Battle, actor: Combatant, skill: Skill, targetId: string | null, strike?: TapResult): void {
  const rng = rngFor(b);
  actor.resource -= skill.cost;
  const damaging = skill.effects.some((e) => e.kind === 'damage');
  const timed = damaging && strike !== undefined ? strike : null;
  if (timed === 'miss') {
    b.misses += 1;
    say(b, `${actor.name} uses ${skill.name}, but the blow goes wide.`);
    checkEnd(b);
    return;
  }
  if (timed === 'perfect') b.crits += 1;
  const foes = living(b, actor.side === 'party' ? 'enemy' : 'party');
  const friends = living(b, actor.side);
  let targets: Combatant[];
  switch (skill.target) {
    case 'enemy':
    case 'ally': {
      const pool = skill.target === 'enemy' ? foes : friends;
      const chosen = pool.find((c) => c.id === targetId) ?? pool[0];
      targets = chosen ? [chosen] : [];
      break;
    }
    case 'all-enemies':
      targets = foes;
      break;
    case 'all-allies':
      targets = friends;
      break;
    case 'self':
      targets = [actor];
      break;
  }
  const parts: string[] = [];
  for (const effect of skill.effects) {
    for (const t of targets) {
      if (t.hp <= 0 && effect.kind !== 'heal') continue;
      switch (effect.kind) {
        case 'damage': {
          const dealt = Math.round(damage(actor, t, effect.power, rng) * (timed === 'perfect' ? CRIT_MULTIPLIER : 1));
          t.hp = Math.max(0, t.hp - dealt);
          parts.push(`${t.name} -${dealt}${timed === 'perfect' ? ' (critical)' : ''}${t.hp === 0 ? ' (falls)' : ''}`);
          break;
        }
        case 'heal': {
          if (t.hp <= 0) continue;
          const amount = Math.round(actor.attack * effect.power);
          const before = t.hp;
          t.hp = Math.min(t.maxHp, t.hp + amount);
          parts.push(`${t.name} +${t.hp - before}`);
          break;
        }
        case 'stun':
          if (rng.chance(effect.chance * (t.boss ? 0.5 : 1))) {
            t.stunned = true;
            parts.push(`${t.name} stunned`);
          }
          break;
        case 'guard':
          t.guard = Math.max(t.guard, effect.turns);
          parts.push(`${t.name} guarded`);
          break;
        case 'weaken':
          t.weaken = Math.max(t.weaken, effect.turns);
          parts.push(`${t.name} weakened`);
          break;
        case 'restore':
          t.resource = Math.min(t.maxResource, t.resource + effect.amount);
          break;
      }
    }
  }
  say(b, `${actor.name} uses ${skill.name}${parts.length ? `: ${parts.join(', ')}` : ''}.`);
  checkEnd(b);
}

function endTurn(b: Battle, actor: Combatant, seconds: number): void {
  b.seconds += seconds;
  if (actor.guard > 0) actor.guard -= 1;
  if (actor.weaken > 0) actor.weaken -= 1;
  b.turnIndex += 1;
  checkEnd(b);
  if (b.outcome === 'ongoing' && b.turnIndex >= b.order.length) {
    if (b.round >= MAX_ROUNDS) {
      b.outcome = 'lost';
      say(b, 'The fight drags on until the party can stand no more.');
      return;
    }
    nextRound(b);
  }
}

function checkEnd(b: Battle): void {
  if (b.outcome !== 'ongoing') return;
  if (living(b, 'enemy').length === 0) {
    b.outcome = 'won';
    b.seconds += SECONDS.outro;
  } else if (living(b, 'party').length === 0) {
    b.outcome = 'lost';
    b.seconds += SECONDS.outro;
  }
}

function say(b: Battle, text: string): void {
  b.log.push({ round: b.round, text });
}

// ---------------------------------------------------------------------------
// Running a whole Battle

/** Chooses actions for party members (a bot, or the console UI). */
export type PartyPolicy = (b: Battle, actor: Combatant) => PartyChoice;

export function runBattle(
  b: Battle,
  pack: GenrePack,
  policy: PartyPolicy,
  defend: DefenseResolver,
): Battle {
  let guard = 0;
  while (b.outcome === 'ongoing' && guard++ < 1000) {
    const actor = currentActor(b);
    if (!actor) break;
    if (actor.side === 'party') partyAct(b, policy(b, actor));
    else enemyAct(b, pack, defend);
  }
  return b;
}

export function battleMinutes(b: Battle): number {
  return Math.round((b.seconds / 60) * 100) / 100;
}
