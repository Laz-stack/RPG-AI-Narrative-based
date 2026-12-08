/**
 * A small condition language shared by Events and Endings, evaluated against
 * named metrics computed from the World state. Content (JSON) can only ask
 * about these metrics, so the AI and the content never touch state directly.
 */
import { z } from 'zod';
import type { RunSeed } from '../runSeed.js';
import { unavailableNpcs, type WorldState } from './state.js';

export const METRICS = [
  'pressure',
  'minutes',
  'day',
  'tick',
  'beatsDone',
  'beatsTotal',
  /** 0 to 1: how far through the ordinary Beats the player is. */
  'storyProgress',
  'fights',
  'fightsWon',
  'fightsLost',
  'fightsAvoided',
  /** Expected Fights by now minus actual Fights. Positive means too few Fights. */
  'fightDeficit',
  'ticksSinceProgress',
  'minutesSinceProgress',
  'recentDefeats',
  'partySize',
  /** 0 to 1. */
  'partyHp',
  'regionDepth',
  'alliesCount',
  'deaths',
  'betrayals',
  'activeEncountersHere',
  'cluesKnown',
  'hostileFactions',
  'friendlyFactions',
  'approach.talk',
  'approach.sneak',
  'approach.steal',
  'approach.read',
  'approach.fight',
  /** 1 if the twist Key NPC is alive, not yet betrayed and in the party. */
  'twistInParty',
  'twistAvailable',
  'peakPressure',
  /** Share of all Approaches used that were fights (0 to 1). */
  'combatShare',
  /** Share of all Approaches used that were talk or read (0 to 1). */
  'wordsShare',
  /** Companions in the party right now. */
  'companions',
  /** 1 if the finale was won in battle. */
  'antagonistDefeated',
] as const;
export type Metric = (typeof METRICS)[number];

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { metric: Metric; op: '>=' | '<=' | '>' | '<' | '=='; value: number }
  | { flag: string }
  | { status: 'playing' | 'finale' | 'ended' }
  /** How the Final Beat was reached. */
  | { finale: ('fight' | 'confront' | 'prepared' | 'ritual')[] }
  | { objective: ('seal' | 'destroy' | 'bargain' | 'claim' | 'escape')[] };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ all: z.array(ConditionSchema) }),
    z.object({ any: z.array(ConditionSchema) }),
    z.object({ not: ConditionSchema }),
    z.object({
      metric: z.enum(METRICS),
      op: z.enum(['>=', '<=', '>', '<', '==']),
      value: z.number(),
    }),
    z.object({ flag: z.string() }),
    z.object({ status: z.enum(['playing', 'finale', 'ended']) }),
    z.object({ finale: z.array(z.enum(['fight', 'confront', 'prepared', 'ritual'])) }),
    z.object({ objective: z.array(z.enum(['seal', 'destroy', 'bargain', 'claim', 'escape'])) }),
  ]),
);

/** Target number of Fights for a full Run (the spec asks for 8 to 10). */
export const TARGET_FIGHTS = 9;
/** Expected Run length in minutes for pacing (the spec asks for 30 to 45). */
export const TARGET_MINUTES = 38;

export function computeMetrics(seed: RunSeed, state: WorldState): Record<Metric, number> {
  const regular = seed.beats.filter((b) => !b.final);
  const beatsDoneRegular = regular.filter((b) => state.beats.includes(b.id)).length;
  const fights = state.ledger.fightsWon + state.ledger.fightsLost;
  // Expected Fights grow with story progress and elapsed time, whichever is ahead.
  const progressShare = Math.max(beatsDoneRegular / Math.max(1, regular.length), state.clock.minutes / TARGET_MINUTES);
  const expectedFights = Math.min(TARGET_FIGHTS, TARGET_FIGHTS * progressShare);
  const maxHp = state.party.reduce((sum, m) => sum + Math.max(1, m.maxHp), 0);
  const hp = state.party.reduce((sum, m) => sum + Math.max(0, m.hp), 0);
  const twist = state.npcs[seed.twist.npcId]!;
  const region = seed.regions.find((r) => r.id === state.location)!;
  const stances = Object.values(state.factions).map((f) => f.stance);
  const approachTotal = Object.values(state.ledger.approaches).reduce((a, b) => a + b, 0);
  return {
    pressure: state.pressure,
    minutes: state.clock.minutes,
    day: state.clock.day,
    tick: state.clock.tick,
    beatsDone: state.beats.length,
    beatsTotal: seed.beats.length,
    storyProgress: beatsDoneRegular / Math.max(1, regular.length),
    fights,
    fightsWon: state.ledger.fightsWon,
    fightsLost: state.ledger.fightsLost,
    fightsAvoided: state.ledger.fightsAvoided,
    fightDeficit: expectedFights - fights,
    ticksSinceProgress: state.director.ticksSinceProgress,
    minutesSinceProgress: state.clock.minutes - state.director.minutesAtLastProgress,
    recentDefeats: state.director.recentDefeats,
    partySize: state.party.length,
    partyHp: maxHp > 0 ? hp / maxHp : 0,
    regionDepth: region.depth,
    alliesCount: state.allies.filter((a) => !unavailableNpcs(state).has(a)).length,
    deaths: state.ledger.deaths.length,
    betrayals: state.ledger.betrayals.length,
    activeEncountersHere: state.encounters.filter((e) => e.regionId === state.location && e.status === 'active').length,
    cluesKnown: state.knownFacts.filter((f) => seed.truth.clueFactIds.includes(f)).length,
    hostileFactions: stances.filter((s) => s <= -2).length,
    friendlyFactions: stances.filter((s) => s >= 2).length,
    'approach.talk': state.ledger.approaches.talk,
    'approach.sneak': state.ledger.approaches.sneak,
    'approach.steal': state.ledger.approaches.steal,
    'approach.read': state.ledger.approaches.read,
    'approach.fight': state.ledger.approaches.fight,
    twistInParty: twist.alive && !twist.betrayed && twist.inParty ? 1 : 0,
    twistAvailable: twist.alive && !twist.betrayed ? 1 : 0,
    peakPressure: state.ledger.peakPressure,
    combatShare: approachTotal ? state.ledger.approaches.fight / approachTotal : 0,
    wordsShare: approachTotal ? (state.ledger.approaches.talk + state.ledger.approaches.read) / approachTotal : 0,
    companions: state.party.length - 1,
    antagonistDefeated: state.ledger.finaleRoute === 'fight' ? 1 : 0,
  };
}

export function evaluate(
  cond: Condition,
  metrics: Record<Metric, number>,
  state: WorldState,
  seed?: RunSeed,
): boolean {
  if ('all' in cond) return cond.all.every((c) => evaluate(c, metrics, state, seed));
  if ('any' in cond) return cond.any.some((c) => evaluate(c, metrics, state, seed));
  if ('not' in cond) return !evaluate(cond.not, metrics, state, seed);
  if ('finale' in cond) return state.ledger.finaleRoute !== null && cond.finale.includes(state.ledger.finaleRoute);
  if ('objective' in cond) return !!seed && cond.objective.includes(seed.finale.objective);
  if ('flag' in cond) return state.flags.includes(cond.flag);
  if ('status' in cond) return state.status.kind === cond.status;
  const v = metrics[cond.metric];
  switch (cond.op) {
    case '>=':
      return v >= cond.value;
    case '<=':
      return v <= cond.value;
    case '>':
      return v > cond.value;
    case '<':
      return v < cond.value;
    case '==':
      return v === cond.value;
  }
}
