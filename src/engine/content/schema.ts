/**
 * Schemas for authored content (Genre packs and genre-neutral core data).
 *
 * Content is plain JSON so it can be read, edited and later shared with the
 * browser client. Every file is validated on load, so a typo in a table fails
 * loudly instead of producing a broken Run Seed.
 */
import { z } from 'zod';

export const ApproachSchema = z.enum(['talk', 'sneak', 'steal', 'read', 'fight']);
export type Approach = z.infer<typeof ApproachSchema>;
export const APPROACHES: readonly Approach[] = ApproachSchema.options;

export const ObjectiveIdSchema = z.enum(['seal', 'destroy', 'bargain', 'claim', 'escape']);
export type ObjectiveId = z.infer<typeof ObjectiveIdSchema>;

export const FinaleTypeSchema = z.enum(['battle', 'choice', 'battle-then-choice']);
export type FinaleType = z.infer<typeof FinaleTypeSchema>;

export const ArchetypeIdSchema = z.enum([
  'mentor',
  'traitor',
  'rival',
  'witness',
  'broker',
  'zealot',
  'innocent',
  'guardian',
]);
export type ArchetypeId = z.infer<typeof ArchetypeIdSchema>;

export const RegionKindSchema = z.enum(['hub', 'wild', 'interior', 'deep']);
export type RegionKind = z.infer<typeof RegionKindSchema>;

const id = z.string().regex(/^[a-z0-9-]+$/, 'ids are lowercase-kebab');
const text = z.string().min(1);

/**
 * A requirement pattern in a route template, resolved during generation:
 * - `npc:<archetype>` / `npc:any`: that Key NPC must be present and willing.
 * - `ally:<archetype>` / `ally:any`: that Key NPC must trust the player.
 * - `item`: a new key item is created and placed somewhere reachable.
 * - `beat:previous`: the previous Beat must be complete.
 */
const RequirementPatternSchema = z.string().regex(/^(npc|ally):[a-z-]+$|^item$|^beat:previous$/);

/** Where a route takes place. */
const WherePatternSchema = z.enum(['npc-home', 'any', 'hub', 'deepest-open']);

export const RouteTemplateSchema = z.object({
  approach: ApproachSchema,
  /** Player-facing text. Placeholders: {npc} {item} {region} {faction} {threat}. */
  text,
  needs: z.array(RequirementPatternSchema).default([]),
  where: WherePatternSchema.default('any'),
  /** Item name pool used when `needs` contains `item`. */
  itemNames: z.array(text).optional(),
});
export type RouteTemplate = z.infer<typeof RouteTemplateSchema>;

export const BeatTemplateSchema = z.object({
  id,
  phase: z.enum(['early', 'mid', 'late']),
  title: text,
  summary: text,
  routes: z.array(RouteTemplateSchema).min(3),
});
export type BeatTemplate = z.infer<typeof BeatTemplateSchema>;

export const TruthSchema = z.object({
  id,
  name: text,
  /** The hidden fact, written for the Antagonist reveal. */
  reveal: text,
  objectives: z.array(ObjectiveIdSchema).min(1),
  /** Clues pointing at this Truth, revealed over the Run. */
  clues: z.array(text).min(3),
});
export type Truth = z.infer<typeof TruthSchema>;

export const AntagonistTemplateSchema = z.object({
  id,
  title: text,
  /** What the Antagonist looks like to the public. */
  publicFace: text,
  motive: text,
  truths: z.array(id).min(1),
  classId: id,
});
export type AntagonistTemplate = z.infer<typeof AntagonistTemplateSchema>;

export const FactionTemplateSchema = z.object({
  id,
  name: text,
  wants: z.array(text).min(1),
  fears: z.array(text).min(1),
  secrets: z.array(text).min(1),
  homeKinds: z.array(RegionKindSchema).min(1),
});
export type FactionTemplate = z.infer<typeof FactionTemplateSchema>;

export const ArchetypeSchema = z.object({
  id: ArchetypeIdSchema,
  description: text,
  /** Can this slot join the party as a Companion? */
  companion: z.boolean(),
  occupations: z.array(text).min(1),
});
export type Archetype = z.infer<typeof ArchetypeSchema>;

export const NpcTraitsSchema = z.object({
  givenNames: z.array(text).min(20),
  familyNames: z.array(text).min(10),
  wants: z.array(text).min(6),
  fears: z.array(text).min(6),
  secrets: z.array(text).min(6),
  /** Favors that win a Key NPC's trust. Never `fight`, so an ally is always reachable without combat. */
  favors: z
    .array(z.object({ approach: ApproachSchema.exclude(['fight']), text }))
    .min(6),
});
export type NpcTraits = z.infer<typeof NpcTraitsSchema>;

export const RegionTemplateSchema = z.object({
  id,
  name: text,
  kind: RegionKindSchema,
  description: text,
  sceneryVariants: z.array(text).min(2),
  chestSpots: z.array(text).min(2),
  encounterSpots: z.array(text).min(2),
  /** Enemy type ids that can appear here. */
  enemies: z.array(id).min(1),
});
export type RegionTemplate = z.infer<typeof RegionTemplateSchema>;

const LockRoutePatternSchema = z.object({
  approach: ApproachSchema,
  text,
  /** `item`, `ally:any`, `beat:any` (a Beat that is reachable before this Region). */
  needs: z.array(z.string().regex(/^item$|^ally:any$|^beat:any$/)).default([]),
  itemNames: z.array(text).optional(),
});

export const LockTemplateSchema = z.object({
  id,
  name: text,
  kinds: z.array(RegionKindSchema).min(1),
  routes: z.array(LockRoutePatternSchema).min(2),
});
export type LockTemplate = z.infer<typeof LockTemplateSchema>;

export const TwistTemplateSchema = z.object({
  id,
  text: text,
  /** Which Archetype slot the twist lands on. */
  target: ArchetypeIdSchema,
  betrayal: z.enum(['fight', 'leave', 'none']),
  /** If set, the target reveals a True form with this Class. */
  trueForm: z
    .object({ title: text, classId: id })
    .optional(),
});
export type TwistTemplate = z.infer<typeof TwistTemplateSchema>;

export const ObjectiveFlavorSchema = z.object({
  id: ObjectiveIdSchema,
  title: text,
  /** Shown at Run start. Placeholder {threat}. */
  brief: text,
  finaleRoutes: z.object({
    fight: text,
    prepared: text,
    ritual: text,
    ritualItems: z.array(text).min(2),
  }),
});
export type ObjectiveFlavor = z.infer<typeof ObjectiveFlavorSchema>;

export const SkillSchema = z.object({
  id,
  name: text,
  cost: z.number().int().min(0),
  target: z.enum(['enemy', 'all-enemies', 'ally', 'all-allies', 'self']),
  effects: z
    .array(
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('damage'), power: z.number().positive() }),
        z.object({ kind: z.literal('heal'), power: z.number().positive() }),
        z.object({ kind: z.literal('stun'), chance: z.number().min(0).max(1) }),
        z.object({ kind: z.literal('guard'), turns: z.number().int().positive() }),
        z.object({ kind: z.literal('weaken'), turns: z.number().int().positive() }),
        z.object({ kind: z.literal('restore'), amount: z.number().int().positive() }),
      ]),
    )
    .min(1),
  /** True for the genre ability slot (spell, gadget, trick). */
  ability: z.boolean().default(false),
});
export type Skill = z.infer<typeof SkillSchema>;

export const ClassSchema = z.object({
  id,
  name: text,
  /** Player and Companion classes can be picked for the party; enemy classes only for foes and True forms. */
  playable: z.boolean(),
  stats: z.object({
    hp: z.number().int().positive(),
    resource: z.number().int().min(0),
    attack: z.number().int().positive(),
    defense: z.number().int().min(0),
    speed: z.number().int().positive(),
  }),
  skills: z.array(SkillSchema).length(4),
  /** Attack patterns used when this class acts as an enemy. */
  patterns: z.array(id).min(1),
});
export type ClassDef = z.infer<typeof ClassSchema>;

export const EnemyTypeSchema = z.object({
  id,
  name: text,
  stats: z.object({
    hp: z.number().int().positive(),
    attack: z.number().int().positive(),
    defense: z.number().int().min(0),
    speed: z.number().int().positive(),
  }),
  moves: z
    .array(
      z.object({
        name: text,
        pattern: id,
        power: z.number().positive(),
        stun: z.number().min(0).max(1).optional(),
      }),
    )
    .min(1),
});
export type EnemyType = z.infer<typeof EnemyTypeSchema>;

export const PackMetaSchema = z.object({
  genre: z.enum(['dark-fantasy', 'sci-fi', 'noir']),
  name: text,
  displayNames: z.object({
    pressureClock: text,
    abilitySlot: text,
    abilityResource: text,
    threat: text,
  }),
  tone: z.object({
    /** Words that must never appear in Run text for this Genre. */
    banned: z.array(z.string().min(2)),
  }),
});
export type PackMeta = z.infer<typeof PackMetaSchema>;

export const AttackPatternSchema = z.object({
  id,
  name: text,
  strikes: z.number().int().positive(),
  /** Timing window for a dodge or parry, in milliseconds (used by the later real-time layer). */
  windowMs: z.number().int().positive(),
  /** 0 = trivial, 1 = nearly impossible. Used by the simulated Defense result. */
  difficulty: z.number().min(0).max(1),
  hitsParty: z.boolean(),
  telegraph: text,
});
export type AttackPattern = z.infer<typeof AttackPatternSchema>;
