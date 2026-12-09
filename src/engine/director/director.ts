/**
 * The Live Director. On each Story tick it looks at a summary of the Run and
 * picks a few Events from the library. This file holds:
 *
 * - `directorCandidates`: the Events that are allowed right now, with a
 *   pacing weight. This is where the pacing rules live, in code.
 * - `ruleDirector`: picks from the candidates by weight (no AI).
 * - `applyDirectorPlan`: validates a plan (from any Director, AI included)
 *   against the candidates, then plays it. Anything not allowed is rejected.
 */
import type { EngineContext } from '../world/actions.js';
import { runtimeRng } from '../world/actions.js';
import { computeMetrics, evaluate } from '../world/conditions.js';
import type { StoryTick, TickKind, WorldState } from '../world/state.js';
import { applyEffects, pickExpendableNpc } from './effects.js';
import type { EventDef } from './events.js';

/** Major Events need at least this many Story ticks and minutes between them. */
export const MAJOR_COOLDOWN_TICKS = 3;
export const MAJOR_COOLDOWN_MINUTES = 4;
/** Never more than this many Events per Story tick. */
export const MAX_EVENTS_PER_TICK = 2;
/** The same Event never repeats within this many ticks. */
export const REPEAT_GAP_TICKS = 4;

export type Mood = 'stalling' | 'struggling' | 'needs-fights' | 'enough-fights' | 'steady';

export interface Candidate {
  event: EventDef;
  weight: number;
  reason: string;
}

export interface DirectorInput {
  ctx: EngineContext;
  state: WorldState;
  ticks: StoryTick[];
}

export interface DirectorPick {
  eventId: string;
  reason?: string;
}

export interface DirectorPlan {
  picks: DirectorPick[];
}

export interface Director {
  name: string;
  decide(input: DirectorInput, candidates: Candidate[]): DirectorPlan | Promise<DirectorPlan>;
}

export function moods(input: DirectorInput): Mood[] {
  const m = computeMetrics(input.ctx.seed, input.state);
  const out: Mood[] = [];
  if (m.ticksSinceProgress >= 3 || m.minutesSinceProgress >= 8) out.push('stalling');
  if (m.recentDefeats >= 1 || m.partyHp < 0.4) out.push('struggling');
  if (m.fights >= 10) out.push('enough-fights');
  else if (m.fightDeficit >= 1) out.push('needs-fights');
  if (!out.length) out.push('steady');
  return out;
}

export function directorCandidates(input: DirectorInput): Candidate[] {
  const { ctx, state, ticks } = input;
  if (state.status.kind !== 'playing' || ticks.length === 0) return [];
  const metrics = computeMetrics(ctx.seed, state);
  const tickKinds = new Set<TickKind>(ticks.map((t) => t.kind));
  const mood = new Set(moods(input));
  const tick = state.clock.tick;
  const cooling =
    tick - state.director.lastMajorTick < MAJOR_COOLDOWN_TICKS ||
    state.clock.minutes - state.director.lastMajorMinute < MAJOR_COOLDOWN_MINUTES;

  const out: Candidate[] = [];
  for (const event of ctx.library.events) {
    if (!event.triggers.some((t) => tickKinds.has(t))) continue;
    if (!evaluate(event.when, metrics, state)) continue;
    const past = state.director.history.filter((h) => h.eventId === event.id);
    if (event.once && past.length) continue;
    if (past.some((h) => tick - h.tick < REPEAT_GAP_TICKS)) continue;
    if (event.major && cooling && !event.mandatory) continue;
    if (event.id === 'npc-endangered' && !deathAffordable(input)) continue;

    let weight = event.weight;
    const why: string[] = [];
    if (event.kind === 'pressure') {
      if (mood.has('stalling')) (weight *= 3), why.push('stalling raises pressure');
      if (mood.has('struggling')) (weight *= 0.3), why.push('player is struggling');
    }
    if (event.kind === 'relief') {
      if (mood.has('struggling')) (weight *= 4), why.push('struggling lowers pressure');
      else weight *= 0.2;
    }
    if (event.kind === 'combat') {
      if (mood.has('enough-fights')) weight = 0;
      else if (mood.has('needs-fights')) (weight *= 2 + metrics.fightDeficit), why.push('too few Fights so far');
      if (mood.has('struggling')) weight *= 0.3;
    }
    if (weight <= 0) continue;
    out.push({ event, weight, reason: why.join('; ') || 'fits the moment' });
  }
  return out.sort((a, b) => Number(b.event.mandatory) - Number(a.event.mandatory) || b.weight - a.weight);
}

/** Would some Key NPC dying still leave the Run winnable? */
function deathAffordable(input: DirectorInput): boolean {
  return !!pickExpendableNpc(input);
}

/** The rule-based Director: mandatory Events first, then weighted picks. */
export const ruleDirector: Director = {
  name: 'rules',
  decide(input, candidates) {
    const rng = runtimeRng(input.state, 'director');
    const picks: DirectorPick[] = [];
    for (const c of candidates.filter((c) => c.event.mandatory)) {
      if (picks.length < MAX_EVENTS_PER_TICK) picks.push({ eventId: c.event.id, reason: 'mandatory' });
    }
    const mood = moods(input);
    const urgent = mood.some((m) => m === 'stalling' || m === 'struggling' || m === 'needs-fights');
    const majors = candidates.filter((c) => c.event.major && !c.event.mandatory);
    const minors = candidates.filter((c) => !c.event.major);
    const hasMajor = () => picks.some((p) => candidates.find((c) => c.event.id === p.eventId)?.event.major);
    if (majors.length && !hasMajor() && picks.length < MAX_EVENTS_PER_TICK && rng.chance(urgent ? 0.9 : 0.4)) {
      const c = rng.weighted(majors, (x) => x.weight);
      picks.push({ eventId: c.event.id, reason: c.reason });
    }
    if (minors.length && picks.length < MAX_EVENTS_PER_TICK && rng.chance(0.6)) {
      const c = rng.weighted(minors, (x) => x.weight);
      picks.push({ eventId: c.event.id, reason: c.reason });
    }
    return { picks };
  },
};

export interface PlanResult {
  state: WorldState;
  played: string[];
  rejected: { eventId: string; why: string }[];
  /** Ticks caused by the Events themselves (a death, a Betrayal). */
  followUpTicks: StoryTick[];
}

/** Code validates every pick before playing it. */
export function applyDirectorPlan(input: DirectorInput, candidates: Candidate[], plan: DirectorPlan): PlanResult {
  const state = structuredClone(input.state);
  const allowed = new Map(candidates.map((c) => [c.event.id, c]));
  const played: string[] = [];
  const rejected: PlanResult['rejected'] = [];
  const followUpTicks: StoryTick[] = [];
  let majors = 0;

  for (const pick of plan.picks) {
    const c = allowed.get(pick.eventId);
    if (!c) {
      rejected.push({ eventId: pick.eventId, why: 'not allowed right now' });
      continue;
    }
    if (played.includes(pick.eventId)) {
      rejected.push({ eventId: pick.eventId, why: 'duplicate pick' });
      continue;
    }
    if (played.length >= MAX_EVENTS_PER_TICK) {
      rejected.push({ eventId: pick.eventId, why: 'too many Events this tick' });
      continue;
    }
    if (c.event.major && !c.event.mandatory && majors >= 1) {
      rejected.push({ eventId: pick.eventId, why: 'only one major Event per tick' });
      continue;
    }
    if ((state.pendingFight || state.pendingChase) && c.event.effects.some((e) => e.kind === 'chase')) {
      rejected.push({ eventId: pick.eventId, why: 'something is already happening' });
      continue;
    }
    if (state.pendingFight && c.event.effects.some((e) => e.kind === 'spawn-encounter' && e.immediate)) {
      rejected.push({ eventId: pick.eventId, why: 'a Fight is already starting' });
      continue;
    }
    const ticks = applyEffects({ ...input, state }, c.event);
    followUpTicks.push(...ticks);
    if (c.event.major) {
      majors += 1;
      state.director.lastMajorTick = state.clock.tick;
      state.director.lastMajorMinute = state.clock.minutes;
    }
    state.director.history.push({ tick: state.clock.tick, minute: state.clock.minutes, eventId: c.event.id, major: c.event.major });
    played.push(c.event.id);
  }
  return { state, played, rejected, followUpTicks };
}
