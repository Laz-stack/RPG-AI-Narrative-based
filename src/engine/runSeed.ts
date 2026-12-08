/**
 * The Run Seed: the complete story backbone a Seed code expands into.
 *
 * Everything here is concrete (resolved ids, resolved text). The Run Seed is
 * pure structure plus template text; AI Flavor text is layered on later and
 * never changes it.
 */
import { z } from 'zod';
import {
  ApproachSchema,
  ArchetypeIdSchema,
  FinaleTypeSchema,
  ObjectiveIdSchema,
  RegionKindSchema,
} from './content/schema.js';

export const RUN_SEED_VERSION = 1;

const id = z.string().min(1);

export const RequirementSchema = z.discriminatedUnion('kind', [
  /** The Key NPC must be alive, present and not betrayed. */
  z.object({ kind: z.literal('npc'), id }),
  /** The Key NPC must trust the player (won through their favor). */
  z.object({ kind: z.literal('ally'), id }),
  z.object({ kind: z.literal('item'), id }),
  z.object({ kind: z.literal('beat'), id }),
]);
export type Requirement = z.infer<typeof RequirementSchema>;

export const RouteSchema = z.object({
  id,
  approach: ApproachSchema,
  text: z.string().min(1),
  /** Where the Route is attempted. The Region must be open. */
  regionId: id,
  requires: z.array(RequirementSchema),
  /** Final Beat only: which kind of finale Route this is. */
  finale: z.enum(['fight', 'confront', 'prepared', 'ritual']).optional(),
});
export type Route = z.infer<typeof RouteSchema>;

export const FactSchema = z.object({
  id,
  kind: z.enum(['clue', 'truth', 'npc-secret', 'faction-secret', 'twist']),
  text: z.string().min(1),
});
export type Fact = z.infer<typeof FactSchema>;

export const KeyNpcSchema = z.object({
  id,
  name: z.string().min(1),
  /** Null only for the Antagonist, who fills no Archetype slot. */
  archetype: ArchetypeIdSchema.nullable(),
  isAntagonist: z.boolean(),
  occupation: z.string().min(1),
  factionId: id.nullable(),
  homeRegionId: id,
  want: z.string().min(1),
  fear: z.string().min(1),
  secretFactId: id,
  knownFactIds: z.array(id),
  /** Set when this NPC can join the party. */
  classId: id.nullable(),
  /** The Route that wins this NPC's trust. Absent for the Antagonist. */
  favor: RouteSchema.nullable(),
  trueForm: z.object({ title: z.string(), classId: id }).nullable(),
});
export type KeyNpc = z.infer<typeof KeyNpcSchema>;

export const FactionSchema = z.object({
  id,
  templateId: id,
  name: z.string().min(1),
  want: z.string().min(1),
  fear: z.string().min(1),
  secretFactId: id,
});
export type Faction = z.infer<typeof FactionSchema>;

export const EncounterSchema = z.object({
  id,
  regionId: id,
  spot: z.string().min(1),
  enemyIds: z.array(id).min(1),
  /** Strength step; rises with Region depth. */
  tier: z.number().int().min(0),
});
export type Encounter = z.infer<typeof EncounterSchema>;

export const RegionSchema = z.object({
  id,
  templateId: id,
  name: z.string().min(1),
  kind: RegionKindSchema,
  description: z.string().min(1),
  /** 0 for the hub; the Final Beat's Region is the deepest. */
  depth: z.number().int().min(0),
  parentId: id.nullable(),
  scenery: z.string().min(1),
  lockId: id.nullable(),
});
export type Region = z.infer<typeof RegionSchema>;

export const LockSchema = z.object({
  id,
  templateId: id,
  name: z.string().min(1),
  regionId: id,
  routes: z.array(RouteSchema).min(2),
});
export type Lock = z.infer<typeof LockSchema>;

export const ItemSchema = z.object({
  id,
  name: z.string().min(1),
  regionId: id,
  spot: z.string().min(1),
});
export type Item = z.infer<typeof ItemSchema>;

export const BeatSchema = z.object({
  id,
  templateId: id,
  index: z.number().int().min(0),
  title: z.string().min(1),
  summary: z.string().min(1),
  final: z.boolean(),
  routes: z.array(RouteSchema).min(3),
  /** The clue completing this Beat reveals. */
  revealsFactId: id.nullable(),
});
export type Beat = z.infer<typeof BeatSchema>;

export const RunSeedSchema = z.object({
  version: z.literal(RUN_SEED_VERSION),
  seedCode: z.string(),
  genre: z.enum(['dark-fantasy', 'sci-fi', 'noir']),
  /** How many regeneration attempts it took (0 = first try). */
  attempt: z.number().int().min(0),
  fallback: z.boolean(),
  finale: z.object({
    objective: ObjectiveIdSchema,
    title: z.string(),
    brief: z.string(),
    type: FinaleTypeSchema,
  }),
  truth: z.object({ templateId: id, name: z.string(), revealFactId: id, clueFactIds: z.array(id).min(3) }),
  antagonist: z.object({ templateId: id, npcId: id, title: z.string(), motive: z.string(), classId: id }),
  twist: z.object({
    templateId: id,
    npcId: id,
    factId: id,
    betrayal: z.enum(['fight', 'leave', 'none']),
  }),
  playerClassId: id,
  facts: z.array(FactSchema),
  factions: z.array(FactionSchema).min(3).max(4),
  npcs: z.array(KeyNpcSchema).min(6).max(8),
  regions: z.array(RegionSchema).min(3).max(4),
  locks: z.array(LockSchema),
  items: z.array(ItemSchema),
  encounters: z.array(EncounterSchema),
  beats: z.array(BeatSchema).min(4).max(5),
});
export type RunSeed = z.infer<typeof RunSeedSchema>;

/** Convenience lookups. */
export function byId<T extends { id: string }>(list: readonly T[], wanted: string): T {
  const found = list.find((x) => x.id === wanted);
  if (!found) throw new Error(`No entry with id "${wanted}"`);
  return found;
}

export function finalBeat(seed: RunSeed): Beat {
  const beat = seed.beats.find((b) => b.final);
  if (!beat) throw new Error('Run Seed has no Final Beat');
  return beat;
}
