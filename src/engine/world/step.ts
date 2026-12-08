/**
 * One full step of a Run: the player's action, the Live Director's reaction to
 * any Story ticks, and the safety net that keeps the Run winnable.
 */
import {
  applyDirectorPlan,
  directorCandidates,
  ruleDirector,
  type Director,
  type DirectorPlan,
} from '../director/director.js';
import { applyAction, type Action, type EngineContext } from './actions.js';
import { recoverIfStuck } from './progress.js';
import { addJournal, type StoryTick, type WorldState } from './state.js';

export interface DirectorTrace {
  ticks: StoryTick[];
  candidates: { eventId: string; weight: number; reason: string }[];
  plan: DirectorPlan;
  played: string[];
  rejected: { eventId: string; why: string }[];
}

export interface StepResult {
  state: WorldState;
  ticks: StoryTick[];
  director: DirectorTrace[];
  recovered: string[];
}

export async function step(
  ctx: EngineContext,
  prev: WorldState,
  action: Action,
  director: Director = ruleDirector,
): Promise<StepResult> {
  const outcome = applyAction(ctx, prev, action);
  let state = outcome.state;
  const traces: DirectorTrace[] = [];

  // The Director reacts to the action's ticks, then once more to any ticks its
  // own Events caused (a death, a Betrayal). No deeper chains.
  let pending = outcome.ticks;
  for (let pass = 0; pass < 2 && pending.length && state.status.kind === 'playing'; pass++) {
    const input = { ctx, state, ticks: pending };
    const candidates = directorCandidates(input);
    if (!candidates.length) break;
    let plan: DirectorPlan;
    try {
      plan = await director.decide(input, candidates);
    } catch (err) {
      // A failing Director (an AI call, say) must never stop the Run.
      plan = await ruleDirector.decide(input, candidates);
      addJournal(state, 'system', `(Director fell back to rules: ${(err as Error).message})`);
    }
    const result = applyDirectorPlan(input, candidates, plan);
    state = result.state;
    traces.push({
      ticks: pending,
      candidates: candidates.map((c) => ({ eventId: c.event.id, weight: Math.round(c.weight * 100) / 100, reason: c.reason })),
      plan,
      played: result.played,
      rejected: result.rejected,
    });
    pending = result.followUpTicks;
  }

  if (outcome.ticks.length && !outcome.ticks.some((t) => t.kind === 'beat-complete')) {
    state.director.ticksSinceProgress += 1;
  }

  const recovered = state.status.kind === 'playing' ? recoverIfStuck(ctx.seed, state) : [];
  for (const r of recovered) addJournal(state, 'system', `A new way opens: ${r.route.text}.`);
  return { state, ticks: outcome.ticks, director: traces, recovered: recovered.map((r) => r.route.id) };
}
