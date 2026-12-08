/**
 * Endings: chosen by code from the Run ledger, then narrowed by the player's
 * last-scene choice.
 *
 * The playthrough decides which 2 or 3 Endings are available. A choice scene
 * (any finale reached by preparation, or a battle followed by a choice) lets
 * the player pick among them; a pure battle finale takes the first.
 * The epilogue is composed from the Ending, the method (how the Final Beat
 * was reached) and the cost (deaths, betrayals, the threat breaking).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CONTENT_ROOT } from './content/loader.js';
import type { GenreId } from './seedCode.js';
import type { EngineContext } from './world/actions.js';
import { computeMetrics, ConditionSchema, evaluate } from './world/conditions.js';
import { addJournal, type WorldState } from './world/state.js';

export const EndingSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  bad: z.boolean(),
  /** Higher wins when more than three Endings are available. */
  priority: z.number().int().min(0),
  available: ConditionSchema,
  /** The line offered in the last-scene choice. */
  choice: z.string(),
  text: z.string().min(1),
});
export type Ending = z.infer<typeof EndingSchema>;

export const EndingTableSchema = z.object({
  endings: z.array(EndingSchema).min(4),
  methodLines: z.object({ fight: z.string(), prepared: z.string(), ritual: z.string(), confront: z.string() }),
  costLines: z.object({
    deaths: z.string(),
    betrayal: z.string(),
    threatBroke: z.string(),
    companions: z.string(),
    alone: z.string(),
  }),
});
export type EndingTable = z.infer<typeof EndingTableSchema>;

export const MAX_OFFERED_ENDINGS = 3;

const cache = new Map<GenreId, EndingTable>();
export function loadEndings(genre: GenreId, root = CONTENT_ROOT): EndingTable {
  const cached = cache.get(genre);
  if (cached && root === CONTENT_ROOT) return cached;
  const table = EndingTableSchema.parse(JSON.parse(readFileSync(join(root, genre, 'endings.json'), 'utf8')));
  for (const required of ['fallen-at-the-end', 'worn-down']) {
    if (!table.endings.some((e) => e.id === required && e.bad)) throw new Error(`Endings need a bad Ending "${required}"`);
  }
  if (root === CONTENT_ROOT) cache.set(genre, table);
  return table;
}

export interface FinaleOptions {
  /** True for a pure battle finale won in battle: the first Ending is taken without a choice. */
  automatic: boolean;
  endings: { id: string; title: string; choice: string }[];
}

/** The Endings this playthrough has earned, best first (2 or 3, never empty). */
export function availableEndings(ctx: EngineContext, state: WorldState, table: EndingTable): Ending[] {
  const metrics = computeMetrics(ctx.seed, state);
  const good = table.endings.filter((e) => !e.bad);
  const earned = good
    .filter((e) => evaluate(e.available, metrics, state, ctx.seed))
    .sort((a, b) => b.priority - a.priority);
  const offered = earned.slice(0, MAX_OFFERED_ENDINGS);
  // Always at least two to choose between: add the lowest-priority (always available) one.
  if (offered.length < 2) {
    const fallback = [...good].sort((a, b) => a.priority - b.priority).find((e) => !offered.includes(e));
    if (fallback) offered.push(fallback);
  }
  return offered;
}

export function finaleOptions(ctx: EngineContext, state: WorldState, table: EndingTable): FinaleOptions {
  if (state.status.kind !== 'finale') throw new Error('Not at the finale');
  const endings = availableEndings(ctx, state, table);
  const automatic = state.status.finale === 'fight' && ctx.seed.finale.type === 'battle';
  return {
    automatic,
    endings: (automatic ? endings.slice(0, 1) : endings).map((e) => ({ id: e.id, title: e.title, choice: e.choice })),
  };
}

/** Settles the Run on an Ending. Throws if the Ending was not offered. */
export function chooseEnding(ctx: EngineContext, prev: WorldState, endingId: string, table: EndingTable): WorldState {
  const options = finaleOptions(ctx, prev, table);
  if (!options.endings.some((e) => e.id === endingId)) {
    throw new Error(`Ending ${endingId} is not available; choose from ${options.endings.map((e) => e.id).join(', ')}`);
  }
  const state = structuredClone(prev);
  state.status = { kind: 'ended', endingId };
  state.clock.minutes = Math.round((state.clock.minutes + (options.automatic ? 1 : 2)) * 100) / 100;
  for (const line of composeEpilogue(ctx, state, table)) addJournal(state, 'story', line);
  return state;
}

/** The epilogue: the Ending's text, then how it ended, then what it cost. */
export function composeEpilogue(ctx: EngineContext, state: WorldState, table: EndingTable): string[] {
  if (state.status.kind !== 'ended') throw new Error('The Run has not ended');
  const { seed } = ctx;
  const ending = table.endings.find((e) => e.id === (state.status as { endingId: string }).endingId);
  if (!ending) throw new Error(`Unknown Ending ${(state.status as { endingId: string }).endingId}`);
  const name = (id: string) => seed.npcs.find((n) => n.id === id)?.name ?? id;
  const list = (names: string[]) =>
    names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  const antagonist = seed.npcs.find((n) => n.isAntagonist)!;
  const objective = seed.finale.title.charAt(0).toLowerCase() + seed.finale.title.slice(1);
  const fill = (t: string, extra: Record<string, string> = {}) =>
    t.replace(/\{(\w+)\}/g, (w, k: string) => ({ objective, antagonist: antagonist.name, threat: ctx.pack.meta.displayNames.threat, ...extra })[k] ?? w);

  const lines = [`${ending.title}.`, fill(ending.text)];
  if (!ending.bad && state.ledger.finaleRoute) {
    const final = seed.beats.find((b) => b.final)!;
    const route = final.routes.find((r) => r.finale === state.ledger.finaleRoute);
    const allyId = route?.requires.find((r) => r.kind === 'ally')?.id;
    const itemId = route?.requires.find((r) => r.kind === 'item')?.id;
    lines.push(
      fill(table.methodLines[state.ledger.finaleRoute], {
        ally: allyId ? name(allyId) : 'a friend',
        item: itemId ? (seed.items.find((i) => i.id === itemId)?.name ?? 'relic') : 'relic',
      }),
    );
  }
  const deaths = state.ledger.deaths.filter((id) => !state.ledger.betrayals.includes(id));
  if (deaths.length) lines.push(fill(table.costLines.deaths, { names: list(deaths.map(name)) }));
  for (const id of state.ledger.betrayals) lines.push(fill(table.costLines.betrayal, { name: name(id) }));
  if (state.flags.includes('threat-broke')) lines.push(fill(table.costLines.threatBroke));
  if (!ending.bad) {
    const companions = state.ledger.finalParty.filter((id) => state.npcs[id]?.alive);
    lines.push(companions.length ? fill(table.costLines.companions, { names: list(companions.map(name)) }) : table.costLines.alone);
  }
  return lines;
}
