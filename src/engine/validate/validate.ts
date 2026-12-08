/**
 * Validation of a Run Seed. Runs in code, never by the AI:
 * schema, references, structural rules, tone filter and solvability.
 */
import type { GenrePack } from '../content/loader.js';
import { RunSeedSchema, type Route, type RunSeed } from '../runSeed.js';
import { checkSolvability, type SolvabilityReport } from './solvability.js';

export interface ValidationReport {
  ok: boolean;
  errors: string[];
  solvability: SolvabilityReport | null;
}

export function validateRunSeed(seed: RunSeed, pack: GenrePack): ValidationReport {
  const errors: string[] = [];

  const parsed = RunSeedSchema.safeParse(seed);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`schema: ${issue.path.join('.')}: ${issue.message}`);
    }
    return { ok: false, errors, solvability: null };
  }

  errors.push(...checkReferences(seed, pack));
  if (errors.length) return { ok: false, errors, solvability: null };

  errors.push(...checkStructure(seed));
  errors.push(...checkTone(seed, pack));

  const solvability = checkSolvability(seed);
  if (!solvability.solvable) errors.push('solvability: the Final Beat cannot be reached');
  for (const npcId of solvability.fragileNpcIds) {
    errors.push(`solvability: losing ${npcId} makes the Run unwinnable`);
  }
  if (!solvability.pacifist) {
    errors.push(
      `solvability: no combat-free way through (blocked Beats: ${solvability.combatOnlyBeatIds.join(', ')})`,
    );
  }

  return { ok: errors.length === 0, errors, solvability };
}

function allRoutes(seed: RunSeed): Route[] {
  return [
    ...seed.beats.flatMap((b) => b.routes),
    ...seed.locks.flatMap((l) => l.routes),
    ...seed.npcs.flatMap((n) => (n.favor ? [n.favor] : [])),
  ];
}

function checkReferences(seed: RunSeed, pack: GenrePack): string[] {
  const errors: string[] = [];
  const ids = {
    region: new Set(seed.regions.map((r) => r.id)),
    npc: new Set(seed.npcs.map((n) => n.id)),
    item: new Set(seed.items.map((i) => i.id)),
    beat: new Set(seed.beats.map((b) => b.id)),
    fact: new Set(seed.facts.map((f) => f.id)),
    faction: new Set(seed.factions.map((f) => f.id)),
    lock: new Set(seed.locks.map((l) => l.id)),
    class: new Set(pack.classes.map((c) => c.id)),
    enemy: new Set(pack.enemies.map((e) => e.id)),
  };
  const need = (set: Set<string>, value: string | null, where: string) => {
    if (value !== null && !set.has(value)) errors.push(`reference: ${where} -> unknown "${value}"`);
  };

  for (const route of allRoutes(seed)) {
    need(ids.region, route.regionId, `route ${route.id} region`);
    for (const req of route.requires) {
      need(req.kind === 'ally' ? ids.npc : ids[req.kind], req.id, `route ${route.id} ${req.kind}`);
    }
  }
  for (const n of seed.npcs) {
    need(ids.region, n.homeRegionId, `npc ${n.id} home`);
    need(ids.faction, n.factionId, `npc ${n.id} faction`);
    need(ids.class, n.classId, `npc ${n.id} class`);
    need(ids.fact, n.secretFactId, `npc ${n.id} secret`);
    for (const f of n.knownFactIds) need(ids.fact, f, `npc ${n.id} known fact`);
    if (n.trueForm) need(ids.class, n.trueForm.classId, `npc ${n.id} true form`);
  }
  for (const f of seed.factions) need(ids.fact, f.secretFactId, `faction ${f.id} secret`);
  for (const r of seed.regions) {
    need(ids.region, r.parentId, `region ${r.id} parent`);
    need(ids.lock, r.lockId, `region ${r.id} lock`);
  }
  for (const l of seed.locks) need(ids.region, l.regionId, `lock ${l.id} region`);
  for (const i of seed.items) need(ids.region, i.regionId, `item ${i.id} region`);
  for (const e of seed.encounters) {
    need(ids.region, e.regionId, `encounter ${e.id} region`);
    for (const enemy of e.enemyIds) need(ids.enemy, enemy, `encounter ${e.id} enemy`);
  }
  for (const b of seed.beats) need(ids.fact, b.revealsFactId, `beat ${b.id} clue`);
  need(ids.class, seed.playerClassId, 'player class');
  need(ids.npc, seed.antagonist.npcId, 'antagonist');
  need(ids.class, seed.antagonist.classId, 'antagonist class');
  need(ids.npc, seed.twist.npcId, 'twist npc');
  need(ids.fact, seed.twist.factId, 'twist fact');
  need(ids.fact, seed.truth.revealFactId, 'truth reveal');
  for (const c of seed.truth.clueFactIds) need(ids.fact, c, 'truth clue');
  return errors;
}

function checkStructure(seed: RunSeed): string[] {
  const errors: string[] = [];
  const finals = seed.beats.filter((b) => b.final);
  if (finals.length !== 1) errors.push(`structure: expected exactly one Final Beat, found ${finals.length}`);
  const final = finals[0];
  if (final && final.index !== seed.beats.length - 1) errors.push('structure: the Final Beat must be last');

  for (const beat of seed.beats) {
    if (beat.routes.length < 3) errors.push(`structure: Beat ${beat.id} has ${beat.routes.length} Routes, needs 3`);
    if (beat.final) continue;
    const approaches = new Set(beat.routes.map((r) => r.approach));
    if (approaches.size < 2) errors.push(`structure: Beat ${beat.id} offers only one Approach`);
    if (!beat.routes.some((r) => r.approach !== 'fight')) {
      errors.push(`structure: Beat ${beat.id} has no Route without combat`);
    }
  }
  if (final) {
    const kinds = new Set(final.routes.map((r) => r.finale));
    const battle = seed.finale.type !== 'choice';
    if (battle && !kinds.has('fight')) errors.push('structure: battle finale without a fight Route');
    if (!battle && !kinds.has('confront')) errors.push('structure: choice finale without a confront Route');
    if (!kinds.has('prepared') && !kinds.has('ritual')) {
      errors.push('structure: Final Beat has no prepared (combat-free) Route');
    }
  }

  for (const lock of seed.locks) {
    if (lock.routes.length < 2) errors.push(`structure: Lock ${lock.id} has ${lock.routes.length} Routes, needs 2`);
  }
  for (const region of seed.regions) {
    if (region.depth > 0 && region.lockId === null) errors.push(`structure: Region ${region.id} has no Lock`);
  }
  if (seed.regions.filter((r) => r.depth === 0).length !== 1) errors.push('structure: expected exactly one hub');

  const antagonists = seed.npcs.filter((n) => n.isAntagonist);
  if (antagonists.length !== 1) errors.push(`structure: expected one Antagonist, found ${antagonists.length}`);
  if (seed.twist.npcId === seed.antagonist.npcId) errors.push('structure: the Twist cannot land on the Antagonist');

  const partyClasses = [seed.playerClassId, ...seed.npcs.map((n) => n.classId).filter((c) => c !== null)];
  if (new Set(partyClasses).size !== partyClasses.length) {
    errors.push('structure: two possible party members share a Class');
  }

  const archetypes = seed.npcs.filter((n) => !n.isAntagonist).map((n) => n.archetype);
  if (new Set(archetypes).size !== archetypes.length) errors.push('structure: an Archetype slot is filled twice');
  return errors;
}

/** Collects every string in the Run Seed with a path, for the tone filter. */
function strings(value: unknown, path: string, out: [string, string][]): void {
  if (typeof value === 'string') out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) strings(v, path ? `${path}.${k}` : k, out);
  }
}

export function checkTone(seed: unknown, pack: GenrePack): string[] {
  const banned = pack.meta.tone.banned;
  if (!banned.length) return [];
  const pattern = new RegExp(`\\b(${banned.map(escapeRegExp).join('|')})\\b`, 'i');
  const found: [string, string][] = [];
  strings(seed, '', found);
  return found
    .filter(([, text]) => pattern.test(text))
    .map(([path, text]) => `tone: "${pattern.exec(text)![1]}" at ${path}`);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
