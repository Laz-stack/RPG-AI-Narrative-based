/**
 * Plays a whole Run with a bot, for simulation and tests.
 */
import { loadGenrePack } from '../engine/content/loader.js';
import { ruleDirector, type Director } from '../engine/director/director.js';
import { loadEventLibrary } from '../engine/director/events.js';
import { levelFromBeats, scaledClassStats } from '../engine/combat/stats.js';
import { simulatedChase } from '../engine/combat/policies.js';
import { createRunSeed } from '../engine/seed/create.js';
import type { RunSeed } from '../engine/runSeed.js';
import { parseSeedCode } from '../engine/seedCode.js';
import type { EngineContext, FightResult } from '../engine/world/actions.js';
import { runtimeRng } from '../engine/world/actions.js';
import { startRun, type PendingFight, type WorldState } from '../engine/world/state.js';
import { step, type DirectorTrace } from '../engine/world/step.js';
import { makeBot, type BotStyle } from './bot.js';

export type FightResolver = (ctx: EngineContext, state: WorldState, fight: PendingFight, style: BotStyle) => FightResult;

/** A stand-in for the combat engine: wins most fights, costs some HP. */
export const stubFightResolver: FightResolver = (_ctx, state, fight) => {
  const rng = runtimeRng(state, `stub-${fight.id}`);
  const pWin = Math.max(0.4, 0.9 - 0.06 * fight.tier - 0.05 * (fight.enemyIds.length - 1) + 0.04 * (state.party.length - 1));
  const won = rng.chance(fight.decisive ? Math.min(0.95, pWin + 0.1) : pWin);
  return {
    outcome: won ? 'won' : 'lost',
    minutes: 1.5 + 0.4 * fight.enemyIds.length + 0.5 * fight.bossNpcIds.length,
    party: state.party.map((m) => ({
      id: m.id,
      hp: won ? m.hp - m.maxHp * rng.int(10, 35) / 100 : 0,
      resource: Math.max(0, m.resource - rng.int(2, 6)),
    })),
  };
};

export interface RunSummary {
  seedCode: string;
  style: BotStyle;
  outcome: WorldState['status']['kind'];
  endingId: string | null;
  finaleRoute: string | null;
  minutes: number;
  steps: number;
  fights: number;
  fightsWon: number;
  fightsLost: number;
  fightsAvoided: number;
  beatsDone: number;
  beatsTotal: number;
  peakPressure: number;
  events: string[];
  majorEventTimes: { tick: number; minute: number; eventId: string; mandatory: boolean }[];
  recoveries: number;
  deaths: number;
  betrayals: number;
  approaches: WorldState['ledger']['approaches'];
  stuck: boolean;
  traces: DirectorTrace[];
  finalState: WorldState;
}

export interface SimOptions {
  director?: Director;
  fightResolver?: FightResolver;
  /** How good the simulated player is at chase taps (0 to 1). */
  chaseSkill?: number;
  maxSteps?: number;
  /** Called after every step (for logging). */
  onStep?: (state: WorldState, label: string) => void;
  /** Settle the finale: pick an Ending (M5). Defaults to stopping at the finale. */
  settleFinale?: (ctx: EngineContext, state: WorldState) => WorldState;
}

export function makeContext(seedCode: string): EngineContext {
  const { genre } = parseSeedCode(seedCode);
  const pack = loadGenrePack(genre);
  const library = loadEventLibrary(genre);
  const { seed } = createRunSeed(seedCode, pack);
  return { seed, pack, library };
}

export function newRun(ctx: EngineContext): WorldState {
  const playerClass = ctx.pack.classes.find((c) => c.id === ctx.seed.playerClassId)!;
  const stats = scaledClassStats(playerClass, levelFromBeats(0));
  return startRun(ctx.seed, { hp: stats.maxHp, resource: stats.maxResource });
}

export async function simulateRun(seedCodeOrCtx: string | EngineContext, style: BotStyle, opts: SimOptions = {}): Promise<RunSummary> {
  const ctx = typeof seedCodeOrCtx === 'string' ? makeContext(seedCodeOrCtx) : seedCodeOrCtx;
  const bot = makeBot(style, ctx.seed.seedCode);
  const resolver = opts.fightResolver ?? stubFightResolver;
  let state = newRun(ctx);
  const traces: DirectorTrace[] = [];
  let recoveries = 0;
  let steps = 0;
  let stuck = false;
  const maxSteps = opts.maxSteps ?? 400;

  while (state.status.kind === 'playing' && steps < maxSteps) {
    steps++;
    if (state.pendingFight) {
      const result = resolver(ctx, state, state.pendingFight, style);
      const r = await step(ctx, state, { type: 'resolve-fight', result }, opts.director ?? ruleDirector);
      state = r.state;
      traces.push(...r.director);
      recoveries += r.recovered.length;
      opts.onStep?.(state, `fight ${result.outcome}`);
      continue;
    }
    if (state.pendingChase) {
      const passed = simulatedChase(opts.chaseSkill ?? 0.55, state.pendingChase, `${ctx.seed.seedCode}/${style}`);
      const r = await step(ctx, state, { type: 'resolve-chase', passed }, opts.director ?? ruleDirector);
      state = r.state;
      traces.push(...r.director);
      recoveries += r.recovered.length;
      opts.onStep?.(state, `chase ${passed}/${state.pendingChase ? '?' : 'done'}`);
      continue;
    }
    const choice = bot.choose(ctx, state);
    if (!choice) {
      stuck = true;
      break;
    }
    const r = await step(ctx, state, choice.action, opts.director ?? ruleDirector);
    state = r.state;
    traces.push(...r.director);
    recoveries += r.recovered.length;
    opts.onStep?.(state, choice.label);
  }
  if (steps >= maxSteps && state.status.kind === 'playing') stuck = true;
  if (state.status.kind === 'finale' && opts.settleFinale) state = opts.settleFinale(ctx, state);

  return summarize(ctx.seed, style, state, steps, traces, recoveries, stuck, ctx);
}

function summarize(
  seed: RunSeed,
  style: BotStyle,
  state: WorldState,
  steps: number,
  traces: DirectorTrace[],
  recoveries: number,
  stuck: boolean,
  ctx: EngineContext,
): RunSummary {
  const mandatory = new Set(ctx.library.events.filter((e) => e.mandatory).map((e) => e.id));
  return {
    seedCode: seed.seedCode,
    style,
    outcome: state.status.kind,
    endingId: state.status.kind === 'ended' ? state.status.endingId : null,
    finaleRoute: state.status.kind === 'finale' ? state.status.finale : null,
    minutes: state.clock.minutes,
    steps,
    fights: state.ledger.fightsWon + state.ledger.fightsLost,
    fightsWon: state.ledger.fightsWon,
    fightsLost: state.ledger.fightsLost,
    fightsAvoided: state.ledger.fightsAvoided,
    beatsDone: state.beats.length,
    beatsTotal: seed.beats.length,
    peakPressure: state.ledger.peakPressure,
    events: state.director.history.map((h) => h.eventId),
    majorEventTimes: state.director.history
      .filter((h) => h.major)
      .map((h) => ({ tick: h.tick, minute: h.minute, eventId: h.eventId, mandatory: mandatory.has(h.eventId) })),
    recoveries,
    deaths: state.ledger.deaths.length,
    betrayals: state.ledger.betrayals.length,
    approaches: state.ledger.approaches,
    stuck,
    traces,
    finalState: state,
  };
}
