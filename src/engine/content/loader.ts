/**
 * Loads and validates a Genre pack plus the genre-neutral core content.
 * Node-only (reads files); the browser client will load the same JSON by fetch.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { GenreId } from '../seedCode.js';
import {
  AntagonistTemplateSchema,
  ArchetypeSchema,
  AttackPatternSchema,
  BeatTemplateSchema,
  ClassSchema,
  EnemyTypeSchema,
  FactionTemplateSchema,
  LockTemplateSchema,
  NpcTraitsSchema,
  ObjectiveFlavorSchema,
  PackMetaSchema,
  RegionTemplateSchema,
  TruthSchema,
  TwistTemplateSchema,
} from './schema.js';

export const CONTENT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../content');

export const GenrePackSchema = z.object({
  meta: PackMetaSchema,
  objectives: z.array(ObjectiveFlavorSchema).min(1),
  truths: z.array(TruthSchema).min(3),
  antagonists: z.array(AntagonistTemplateSchema).min(2),
  factions: z.array(FactionTemplateSchema).min(4),
  archetypes: z.array(ArchetypeSchema).min(6),
  npcTraits: NpcTraitsSchema,
  regions: z.array(RegionTemplateSchema).min(4),
  locks: z.array(LockTemplateSchema).min(2),
  beats: z.array(BeatTemplateSchema).min(6),
  twists: z.array(TwistTemplateSchema).min(2),
  classes: z.array(ClassSchema).min(5),
  enemies: z.array(EnemyTypeSchema).min(3),
  attackPatterns: z.array(AttackPatternSchema).min(5),
});
export type GenrePack = z.infer<typeof GenrePackSchema>;

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`Could not read content file ${path}: ${(err as Error).message}`);
  }
}

const cache = new Map<GenreId, GenrePack>();

export function loadGenrePack(genre: GenreId, root = CONTENT_ROOT): GenrePack {
  const cached = cache.get(genre);
  if (cached && root === CONTENT_ROOT) return cached;
  const dir = join(root, genre);
  const raw = {
    meta: readJson(join(dir, 'pack.json')),
    objectives: readJson(join(dir, 'objectives.json')),
    truths: readJson(join(dir, 'truths.json')),
    antagonists: readJson(join(dir, 'antagonists.json')),
    factions: readJson(join(dir, 'factions.json')),
    archetypes: readJson(join(dir, 'archetypes.json')),
    npcTraits: readJson(join(dir, 'npc-traits.json')),
    regions: readJson(join(dir, 'regions.json')),
    locks: readJson(join(dir, 'locks.json')),
    beats: readJson(join(dir, 'beats.json')),
    twists: readJson(join(dir, 'twists.json')),
    classes: readJson(join(dir, 'classes.json')),
    enemies: readJson(join(dir, 'enemies.json')),
    attackPatterns: readJson(join(root, 'core', 'attack-patterns.json')),
  };
  const parsed = GenrePackSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Genre pack "${genre}" is invalid:\n${z.prettifyError(parsed.error)}`);
  }
  checkReferences(parsed.data);
  if (root === CONTENT_ROOT) cache.set(genre, parsed.data);
  return parsed.data;
}

/** Cross-file checks the per-file schemas cannot express. */
function checkReferences(pack: GenrePack): void {
  const errors: string[] = [];
  const classIds = new Set(pack.classes.map((c) => c.id));
  const enemyIds = new Set(pack.enemies.map((e) => e.id));
  const truthIds = new Set(pack.truths.map((t) => t.id));
  const patternIds = new Set(pack.attackPatterns.map((p) => p.id));
  const archetypeIds = new Set(pack.archetypes.map((a) => a.id));

  for (const a of pack.antagonists) {
    if (!classIds.has(a.classId)) errors.push(`antagonist ${a.id}: unknown class ${a.classId}`);
    for (const t of a.truths) if (!truthIds.has(t)) errors.push(`antagonist ${a.id}: unknown truth ${t}`);
  }
  for (const t of pack.twists) {
    if (t.trueForm && !classIds.has(t.trueForm.classId)) {
      errors.push(`twist ${t.id}: unknown true form class ${t.trueForm.classId}`);
    }
    if (!archetypeIds.has(t.target)) errors.push(`twist ${t.id}: archetype ${t.target} not in pack`);
  }
  for (const r of pack.regions) {
    for (const e of r.enemies) if (!enemyIds.has(e)) errors.push(`region ${r.id}: unknown enemy ${e}`);
  }
  for (const c of pack.classes) {
    for (const p of c.patterns) if (!patternIds.has(p)) errors.push(`class ${c.id}: unknown pattern ${p}`);
  }
  for (const e of pack.enemies) {
    for (const m of e.moves) if (!patternIds.has(m.pattern)) errors.push(`enemy ${e.id}: unknown pattern ${m.pattern}`);
  }
  for (const b of pack.beats) {
    for (const r of b.routes) {
      if (r.needs.includes('item') && !r.itemNames?.length) errors.push(`beat ${b.id}: item route without itemNames`);
      for (const need of r.needs) {
        const [kind, arch] = need.split(':');
        if ((kind === 'npc' || kind === 'ally') && arch !== 'any' && !archetypeIds.has(arch as never)) {
          errors.push(`beat ${b.id}: unknown archetype ${arch}`);
        }
      }
    }
  }
  for (const l of pack.locks) {
    for (const r of l.routes) {
      if (r.needs.includes('item') && !r.itemNames?.length) errors.push(`lock ${l.id}: item route without itemNames`);
    }
  }
  const playable = pack.classes.filter((c) => c.playable).length;
  if (playable < 4) errors.push(`need at least 4 playable classes, found ${playable}`);
  if (!pack.regions.some((r) => r.kind === 'hub')) errors.push('need at least one hub region');
  if (!pack.regions.some((r) => r.kind === 'deep')) errors.push('need at least one deep region');

  if (errors.length) throw new Error(`Genre pack "${pack.meta.genre}" has broken references:\n- ${errors.join('\n- ')}`);
}
