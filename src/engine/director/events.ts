/**
 * The Event library: authored, genre-neutral story occurrences the Live
 * Director can choose. Each Event is data: when it may happen, and a list of
 * effects from a fixed set that code knows how to apply. The Director never
 * invents an Event or an effect.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CONTENT_ROOT } from '../content/loader.js';
import type { GenreId } from '../seedCode.js';
import { ConditionSchema } from '../world/conditions.js';

const TickKindSchema = z.enum(['beat-complete', 'npc-died', 'npc-changed-sides', 'region-entered', 'days-passed', 'fight-lost']);

export const EffectSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pressure'), delta: z.number().int() }),
  z.object({
    kind: z.literal('faction-stance'),
    target: z.enum(['random', 'antagonist', 'friendliest', 'most-hostile']),
    delta: z.number().int(),
  }),
  z.object({
    kind: z.literal('npc-trust'),
    target: z.enum(['random-alive', 'random-ally', 'companion']),
    delta: z.number().int(),
  }),
  z.object({
    kind: z.literal('spawn-encounter'),
    where: z.enum(['current', 'random-open']),
    size: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
    tierBonus: z.number().int().min(0),
    /** Starts a Fight right away (an ambush) instead of placing a visible Encounter. */
    immediate: z.boolean(),
  }),
  z.object({ kind: z.literal('reveal-clue') }),
  z.object({ kind: z.literal('heal-party'), fraction: z.number().min(0).max(1) }),
  z.object({ kind: z.literal('restore-resource'), fraction: z.number().min(0).max(1) }),
  /** Relief: a new, easier Route for the current Beat. */
  z.object({ kind: z.literal('open-route'), approach: z.enum(['talk', 'sneak', 'read', 'steal']) }),
  /** A Key NPC dies, but only if the Run stays winnable without them. */
  z.object({ kind: z.literal('npc-dies'), target: z.literal('unprotected') }),
  z.object({ kind: z.literal('npc-moves'), target: z.literal('random-alive') }),
  z.object({ kind: z.literal('betrayal') }),
  z.object({ kind: z.literal('set-flag'), flag: z.string() }),
  /** Someone runs off with the party's supplies or a clue; the player gives chase. */
  z.object({ kind: z.literal('chase'), stakes: z.enum(['supplies', 'clue']) }),
]);
export type Effect = z.infer<typeof EffectSchema>;

export const EventDefSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  kind: z.enum(['pressure', 'relief', 'combat', 'story']),
  /** Major Events respect the cool-down; minor ones do not. */
  major: z.boolean(),
  /** Picked whenever eligible, ignoring cool-down and weights. */
  mandatory: z.boolean().default(false),
  /** Can only happen once per Run. */
  once: z.boolean().default(false),
  triggers: z.array(TickKindSchema).min(1),
  when: ConditionSchema.default({ all: [] }),
  weight: z.number().positive(),
  effects: z.array(EffectSchema).min(1),
});
export type EventDef = z.infer<typeof EventDefSchema>;

export interface EventLibrary {
  events: EventDef[];
  /** Event id -> flavor text variants. Placeholders: {npc} {faction} {region} {clock} {threat}. */
  flavor: Record<string, string[]>;
}

const cache = new Map<GenreId, EventLibrary>();

export function loadEventLibrary(genre: GenreId, root = CONTENT_ROOT): EventLibrary {
  const cached = cache.get(genre);
  if (cached && root === CONTENT_ROOT) return cached;
  const events = z.array(EventDefSchema).parse(JSON.parse(readFileSync(join(root, 'core', 'events.json'), 'utf8')));
  const flavor = z
    .record(z.string(), z.array(z.string().min(1)).min(1))
    .parse(JSON.parse(readFileSync(join(root, genre, 'event-flavor.json'), 'utf8')));
  const ids = new Set<string>();
  for (const e of events) {
    if (ids.has(e.id)) throw new Error(`Duplicate event id ${e.id}`);
    ids.add(e.id);
    if (!flavor[e.id]) throw new Error(`Event ${e.id} has no ${genre} flavor text`);
  }
  const library = { events, flavor };
  if (root === CONTENT_ROOT) cache.set(genre, library);
  return library;
}
