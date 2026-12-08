/**
 * Seed generator: Seed code in, Run Seed out.
 *
 * The generator is a recipe. Every choice is a pick from the Genre pack's
 * authored tables using an Rng derived from the Seed code, so the same code
 * always gives the same Run Seed. It does not judge whether the result is
 * playable; `validateRunSeed` does that, and `createRunSeed` retries or falls
 * back when it is not.
 */
import type { GenrePack } from '../content/loader.js';
import type {
  ArchetypeId,
  BeatTemplate,
  ObjectiveFlavor,
  RegionTemplate,
  RouteTemplate,
} from '../content/schema.js';
import { Rng } from '../rng.js';
import {
  RUN_SEED_VERSION,
  type Beat,
  type Encounter,
  type Fact,
  type Faction,
  type Item,
  type KeyNpc,
  type Lock,
  type Region,
  type Requirement,
  type Route,
  type RunSeed,
} from '../runSeed.js';
import { parseSeedCode } from '../seedCode.js';

const FINALE_TYPE_WEIGHTS = { battle: 0.45, 'battle-then-choice': 0.3, choice: 0.25 } as const;

/** Thrown when the tables cannot produce a Run Seed for this key at all. */
export class GenerationError extends Error {}

interface Ctx {
  pack: GenrePack;
  facts: Fact[];
  regions: Region[];
  npcs: KeyNpc[];
  factions: Faction[];
  items: Item[];
  /** Free chest spots per Region id. */
  freeSpots: Map<string, string[]>;
  threat: string;
}

export function generateRunSeed(seedCode: string, pack: GenrePack, attempt = 0): RunSeed {
  const { code, genre } = parseSeedCode(seedCode);
  if (genre !== pack.meta.genre) {
    throw new GenerationError(`Seed code ${code} is for ${genre}, not ${pack.meta.genre}`);
  }
  const root = new Rng(attempt === 0 ? code : `${code}#${attempt}`);
  const ctx: Ctx = {
    pack,
    facts: [],
    regions: [],
    npcs: [],
    factions: [],
    items: [],
    freeSpots: new Map(),
    threat: pack.meta.displayNames.threat,
  };

  // Finale and Truth.
  const finaleRng = root.fork('finale');
  const objective = finaleRng.pick(pack.objectives);
  const finaleType = finaleRng.weighted(
    Object.keys(FINALE_TYPE_WEIGHTS) as (keyof typeof FINALE_TYPE_WEIGHTS)[],
    (t) => FINALE_TYPE_WEIGHTS[t],
  );
  const truthTemplate = finaleRng.pick(pack.truths.filter((t) => t.objectives.includes(objective.id)));
  const revealFact = addFact(ctx, 'truth', truthTemplate.reveal);
  const clueFacts = truthTemplate.clues.map((c) => addFact(ctx, 'clue', c));

  const antagonistTemplate = root
    .fork('antagonist')
    .pick(pack.antagonists.filter((a) => a.truths.includes(truthTemplate.id)));

  buildRegions(ctx, root.fork('regions'));
  buildFactions(ctx, root.fork('factions'));

  const twistTemplate = root.fork('twist').pick(pack.twists);
  const playerClassId = root.fork('party').pick(pack.classes.filter((c) => c.playable)).id;

  buildCast(ctx, root.fork('cast'), {
    antagonistTitle: antagonistTemplate.title,
    antagonistFace: antagonistTemplate.publicFace,
    twistTarget: twistTemplate.target,
    revealFactId: revealFact.id,
    clueFactIds: clueFacts.map((f) => f.id),
  });
  const antagonist = ctx.npcs.find((n) => n.isAntagonist)!;
  const twistNpc = ctx.npcs.find((n) => n.archetype === twistTemplate.target && !n.isAntagonist)!;
  const twistFact = addFact(ctx, 'twist', fill(twistTemplate.text, { npc: twistNpc.name }));
  twistNpc.knownFactIds.push(twistFact.id);
  antagonist.knownFactIds.push(twistFact.id);
  if (twistTemplate.trueForm) twistNpc.trueForm = { ...twistTemplate.trueForm };

  assignClasses(ctx, root.fork('classes'), playerClassId);
  assignFavors(ctx, root.fork('favors'));

  const beats = buildBeats(ctx, root.fork('beats'), clueFacts.map((f) => f.id), {
    objective,
    finaleType,
    twistNpcId: twistNpc.id,
  });
  const locks = buildLocks(ctx, root.fork('locks'), beats);
  const encounters = buildEncounters(ctx, root.fork('encounters'));

  return {
    version: RUN_SEED_VERSION,
    seedCode: code,
    genre,
    attempt,
    fallback: false,
    finale: {
      objective: objective.id,
      title: objective.title,
      brief: fill(objective.brief, { threat: ctx.threat }),
      type: finaleType,
    },
    truth: {
      templateId: truthTemplate.id,
      name: truthTemplate.name,
      revealFactId: revealFact.id,
      clueFactIds: clueFacts.map((f) => f.id),
    },
    antagonist: {
      templateId: antagonistTemplate.id,
      npcId: antagonist.id,
      title: antagonistTemplate.title,
      motive: antagonistTemplate.motive,
      classId: antagonistTemplate.classId,
    },
    twist: {
      templateId: twistTemplate.id,
      npcId: twistNpc.id,
      factId: twistFact.id,
      betrayal: twistTemplate.betrayal,
    },
    playerClassId,
    facts: ctx.facts,
    factions: ctx.factions,
    npcs: ctx.npcs,
    regions: ctx.regions,
    locks,
    items: ctx.items,
    encounters,
    beats,
  };
}

// ---------------------------------------------------------------------------
// Helpers

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

function addFact(ctx: Ctx, kind: Fact['kind'], text: string): Fact {
  const fact: Fact = { id: `fact-${ctx.facts.length + 1}`, kind, text };
  ctx.facts.push(fact);
  return fact;
}

function regionById(ctx: Ctx, regionId: string): Region {
  return ctx.regions.find((r) => r.id === regionId)!;
}

function hub(ctx: Ctx): Region {
  return ctx.regions.find((r) => r.depth === 0)!;
}

/** Regions open to ordinary Beats (everything but the deep finale Region). */
function beatRegions(ctx: Ctx, maxDepth: number): Region[] {
  return ctx.regions.filter((r) => r.depth <= maxDepth && r.kind !== 'deep');
}

/** Places a key item in a free chest spot in a Region no deeper than `maxDepth`. */
function createItem(ctx: Ctx, rng: Rng, name: string, maxDepth: number): Item | null {
  const candidates = ctx.regions.filter(
    (r) => r.depth <= maxDepth && r.kind !== 'deep' && (ctx.freeSpots.get(r.id)?.length ?? 0) > 0,
  );
  if (candidates.length === 0) return null;
  const region = rng.pick(candidates);
  const spots = ctx.freeSpots.get(region.id)!;
  const spot = spots.splice(rng.int(0, spots.length - 1), 1)[0]!;
  const item: Item = { id: `item-${ctx.items.length + 1}`, name, regionId: region.id, spot };
  ctx.items.push(item);
  return item;
}

// ---------------------------------------------------------------------------
// Regions

function buildRegions(ctx: Ctx, rng: Rng): void {
  const { regions } = ctx.pack;
  const hubTemplate = rng.pick(regions.filter((r) => r.kind === 'hub'));
  const deepTemplate = rng.pick(regions.filter((r) => r.kind === 'deep'));
  const middleCount = rng.int(1, 2);
  const middles = rng.sample(
    regions.filter((r) => r.kind === 'wild' || r.kind === 'interior'),
    middleCount,
  );

  const make = (t: RegionTemplate, depth: number, parentId: string | null): Region => {
    const region: Region = {
      id: `region-${ctx.regions.length + 1}`,
      templateId: t.id,
      name: t.name,
      kind: t.kind,
      description: t.description,
      depth,
      parentId,
      scenery: rng.pick(t.sceneryVariants),
      lockId: null,
    };
    ctx.regions.push(region);
    ctx.freeSpots.set(region.id, rng.shuffle(t.chestSpots));
    return region;
  };

  const hubRegion = make(hubTemplate, 0, null);
  const middleRegions = middles.map((t) => make(t, 1, hubRegion.id));
  make(deepTemplate, 2, rng.pick(middleRegions).id);
}

// ---------------------------------------------------------------------------
// Factions

function buildFactions(ctx: Ctx, rng: Rng): void {
  const count = rng.int(3, 4);
  for (const t of rng.sample(ctx.pack.factions, count)) {
    const secret = addFact(ctx, 'faction-secret', `${t.name}: ${rng.pick(t.secrets)}`);
    ctx.factions.push({
      id: `faction-${ctx.factions.length + 1}`,
      templateId: t.id,
      name: t.name,
      want: rng.pick(t.wants),
      fear: rng.pick(t.fears),
      secretFactId: secret.id,
    });
  }
}

// ---------------------------------------------------------------------------
// Cast

interface CastInput {
  antagonistTitle: string;
  antagonistFace: string;
  twistTarget: ArchetypeId;
  revealFactId: string;
  clueFactIds: string[];
}

function buildCast(ctx: Ctx, rng: Rng, input: CastInput): void {
  const { pack } = ctx;
  const total = rng.int(6, 8);
  const archetypeIds = pack.archetypes.map((a) => a.id);
  const others = archetypeIds.filter((a) => a !== input.twistTarget);
  // Mentor and witness are the most useful slots, so they are favored.
  const priority = new Map(others.map((a) => [a, slotPriority(a, rng)] as const));
  const weighted = [...others].sort((a, b) => priority.get(b)! - priority.get(a)!);
  const slots: ArchetypeId[] = [input.twistTarget, ...weighted.slice(0, total - 2)];

  // Given names never repeat; family names repeat only when the pool runs out.
  const givenNames = rng.shuffle(pack.npcTraits.givenNames);
  const familyNames = rng.shuffle(pack.npcTraits.familyNames);
  const nameFor = (): string => {
    const given = givenNames.shift();
    if (!given) throw new GenerationError('Ran out of unique NPC names');
    if (given.includes(' ')) return given;
    const family = familyNames.shift() ?? rng.pick(pack.npcTraits.familyNames);
    return `${given} ${family}`;
  };
  const secrets = rng.shuffle(pack.npcTraits.secrets);
  const homeFor = (): string => {
    const options = ctx.regions.filter((r) => r.kind !== 'deep');
    return rng.chance(0.6) ? hub(ctx).id : rng.pick(options).id;
  };

  // The Antagonist lives in plain sight in the hub.
  const antagonistSecret = addFact(ctx, 'npc-secret', `secretly ${input.antagonistTitle}`);
  ctx.npcs.push({
    id: 'npc-1',
    name: nameFor(),
    archetype: null,
    isAntagonist: true,
    occupation: input.antagonistFace,
    factionId: rng.chance(0.7) ? rng.pick(ctx.factions).id : null,
    homeRegionId: hub(ctx).id,
    want: rng.pick(pack.npcTraits.wants),
    fear: rng.pick(pack.npcTraits.fears),
    secretFactId: antagonistSecret.id,
    knownFactIds: [antagonistSecret.id, input.revealFactId, ...input.clueFactIds],
    classId: null,
    favor: null,
    trueForm: null,
  });

  slots.forEach((slot, i) => {
    const archetype = pack.archetypes.find((a) => a.id === slot)!;
    const secret = addFact(ctx, 'npc-secret', secrets[i % secrets.length]!);
    const factionId = rng.chance(0.7) ? rng.pick(ctx.factions).id : null;
    const known = [secret.id];
    if (factionId) known.push(ctx.factions.find((f) => f.id === factionId)!.secretFactId);
    if (slot === 'witness') known.push(input.clueFactIds[0]!);
    if (slot === 'mentor') known.push(input.clueFactIds[1]!, input.revealFactId);
    if (slot === 'zealot') known.push(input.clueFactIds[2]!);
    if (rng.chance(0.3)) known.push(rng.pick(input.clueFactIds));
    ctx.npcs.push({
      id: `npc-${ctx.npcs.length + 1}`,
      name: nameFor(),
      archetype: slot,
      isAntagonist: false,
      occupation: rng.pick(archetype.occupations),
      factionId,
      homeRegionId: homeFor(),
      want: rng.pick(pack.npcTraits.wants),
      fear: rng.pick(pack.npcTraits.fears),
      secretFactId: secret.id,
      knownFactIds: [...new Set(known)],
      classId: null,
      favor: null,
      trueForm: null,
    });
  });

  // The broker trades in other people's secrets.
  const broker = ctx.npcs.find((n) => n.archetype === 'broker');
  if (broker) {
    const target = rng.pick(ctx.npcs.filter((n) => n !== broker && !n.isAntagonist));
    broker.knownFactIds.push(target.secretFactId);
  }
}

function slotPriority(slot: ArchetypeId, rng: Rng): number {
  const base = slot === 'mentor' || slot === 'witness' ? 2 : 0;
  return base + rng.next();
}

function assignClasses(ctx: Ctx, rng: Rng, playerClassId: string): void {
  const free = rng.shuffle(
    ctx.pack.classes.filter((c) => c.playable && c.id !== playerClassId).map((c) => c.id),
  );
  const candidates = ctx.npcs.filter(
    (n) => !n.isAntagonist && ctx.pack.archetypes.find((a) => a.id === n.archetype)?.companion,
  );
  for (const npc of rng.shuffle(candidates)) {
    const classId = free.shift();
    if (!classId) break;
    npc.classId = classId;
  }
}

function assignFavors(ctx: Ctx, rng: Rng): void {
  const favors = rng.shuffle(ctx.pack.npcTraits.favors);
  ctx.npcs
    .filter((n) => !n.isAntagonist)
    .forEach((npc, i) => {
      const favor = favors[i % favors.length]!;
      npc.favor = {
        id: `favor-${npc.id}`,
        approach: favor.approach,
        text: fill(favor.text, { npc: npc.name }),
        regionId: npc.homeRegionId,
        requires: [{ kind: 'npc', id: npc.id }],
      };
    });
}

// ---------------------------------------------------------------------------
// Beats

interface FinaleInput {
  objective: ObjectiveFlavor;
  finaleType: RunSeed['finale']['type'];
  twistNpcId: string;
}

function buildBeats(ctx: Ctx, rng: Rng, clueFactIds: string[], finale: FinaleInput): Beat[] {
  const { beats } = ctx.pack;
  const regularCount = rng.int(3, 4);
  const early = rng.pick(beats.filter((b) => b.phase === 'early'));
  const late = rng.pick(beats.filter((b) => b.phase === 'late'));
  const mids = rng.sample(
    beats.filter((b) => b.phase === 'mid'),
    regularCount - 2,
  );
  const ordered: BeatTemplate[] = [early, ...mids, late];

  const result: Beat[] = [];
  ordered.forEach((template, index) => {
    const beatId = `beat-${index + 1}`;
    // The first Beat happens in the hub; later ones anywhere outside the deep Region.
    const maxDepth = index === 0 ? 0 : 1;
    const previous = result[index - 1];
    const routes: Route[] = [];
    for (const routeTemplate of rng.shuffle(template.routes)) {
      if (routes.length >= 4) break;
      const route = resolveBeatRoute(ctx, rng, routeTemplate, {
        routeId: `${beatId}-route-${routes.length + 1}`,
        maxDepth,
        previousBeatId: previous?.id,
      });
      if (route) routes.push(route);
    }
    result.push({
      id: beatId,
      templateId: template.id,
      index,
      title: template.title,
      summary: fill(template.summary, { threat: ctx.threat }),
      final: false,
      routes,
      revealsFactId: clueFactIds[index] ?? null,
    });
  });

  result.push(buildFinalBeat(ctx, rng, result, finale));
  return result;
}

interface RouteContext {
  routeId: string;
  maxDepth: number;
  previousBeatId: string | undefined;
}

function resolveBeatRoute(ctx: Ctx, rng: Rng, t: RouteTemplate, rc: RouteContext): Route | null {
  const requires: Requirement[] = [];
  const values: Record<string, string> = { threat: ctx.threat };
  let npc: KeyNpc | undefined;
  const allowed = beatRegions(ctx, rc.maxDepth);
  const allowedIds = new Set(allowed.map((r) => r.id));

  for (const need of t.needs) {
    if (need === 'beat:previous') continue;
    if (need === 'item') {
      const item = createItem(ctx, rng, rng.pick(t.itemNames ?? ['strongbox']), rc.maxDepth);
      if (!item) return null;
      requires.push({ kind: 'item', id: item.id });
      values.item = item.name;
      continue;
    }
    const [kind, archetype] = need.split(':') as ['npc' | 'ally', string];
    const pool = ctx.npcs.filter(
      (n) =>
        !n.isAntagonist &&
        allowedIds.has(n.homeRegionId) &&
        (archetype === 'any' || n.archetype === archetype),
    );
    const fallbackPool = ctx.npcs.filter((n) => !n.isAntagonist && allowedIds.has(n.homeRegionId));
    const chosen = pool.length ? rng.pick(pool) : fallbackPool.length ? rng.pick(fallbackPool) : null;
    if (!chosen) return null;
    npc = chosen;
    requires.push({ kind: 'npc', id: chosen.id });
    if (kind === 'ally') requires.push({ kind: 'ally', id: chosen.id });
    values.npc = chosen.name;
  }
  if (rc.previousBeatId) requires.push({ kind: 'beat', id: rc.previousBeatId });

  let regionId: string;
  switch (t.where) {
    case 'npc-home':
      regionId = npc ? npc.homeRegionId : rng.pick(allowed).id;
      break;
    case 'hub':
      regionId = hub(ctx).id;
      break;
    case 'deepest-open': {
      const deepest = Math.max(...allowed.map((r) => r.depth));
      regionId = rng.pick(allowed.filter((r) => r.depth === deepest)).id;
      break;
    }
    default:
      regionId = rng.pick(allowed).id;
  }
  values.region = regionById(ctx, regionId).name;
  values.faction = rng.pick(ctx.factions).name;

  return {
    id: rc.routeId,
    approach: t.approach,
    text: fill(t.text, values),
    regionId,
    requires,
  };
}

function buildFinalBeat(ctx: Ctx, rng: Rng, regular: Beat[], finale: FinaleInput): Beat {
  const beatId = `beat-${regular.length + 1}`;
  const deep = ctx.regions.find((r) => r.kind === 'deep')!;
  const lastRegular = regular[regular.length - 1]!;
  const afterLast: Requirement = { kind: 'beat', id: lastRegular.id };
  const flavor = finale.objective.finaleRoutes;
  const routes: Route[] = [];

  if (finale.finaleType === 'choice') {
    routes.push({
      id: `${beatId}-confront`,
      approach: 'talk',
      text: `Confront the truth of ${ctx.threat} and decide`,
      regionId: deep.id,
      requires: [afterLast],
      finale: 'confront',
    });
  } else {
    routes.push({
      id: `${beatId}-fight`,
      approach: 'fight',
      text: flavor.fight,
      regionId: deep.id,
      requires: [afterLast],
      finale: 'fight',
    });
  }

  // Preparation: an ally the player has won over, preferably not the twist target.
  const allyPool = ctx.npcs.filter((n) => !n.isAntagonist && n.id !== finale.twistNpcId);
  const ally = rng.pick(allyPool.length ? allyPool : ctx.npcs.filter((n) => !n.isAntagonist));
  routes.push({
    id: `${beatId}-prepared`,
    approach: 'talk',
    text: `${flavor.prepared} (${ally.name})`,
    regionId: deep.id,
    requires: [afterLast, { kind: 'npc', id: ally.id }, { kind: 'ally', id: ally.id }],
    finale: 'prepared',
  });

  const ritualItem = createItem(ctx, rng, rng.pick(flavor.ritualItems), 1);
  if (ritualItem) {
    routes.push({
      id: `${beatId}-ritual`,
      approach: 'read',
      text: fill(flavor.ritual, { item: ritualItem.name }),
      regionId: deep.id,
      requires: [afterLast, { kind: 'item', id: ritualItem.id }],
      finale: 'ritual',
    });
  }

  return {
    id: beatId,
    templateId: `final-${finale.objective.id}`,
    index: regular.length,
    title: finale.objective.title,
    summary: fill(finale.objective.brief, { threat: ctx.threat }),
    final: true,
    routes,
    revealsFactId: null,
  };
}

// ---------------------------------------------------------------------------
// Locks

function buildLocks(ctx: Ctx, rng: Rng, beats: Beat[]): Lock[] {
  const locks: Lock[] = [];
  const regular = beats.filter((b) => !b.final);
  for (const region of ctx.regions.filter((r) => r.depth > 0)) {
    const options = ctx.pack.locks.filter((l) => l.kinds.includes(region.kind));
    const template = rng.pick(options.length ? options : ctx.pack.locks);
    const lockId = `lock-${locks.length + 1}`;
    const parentId = region.parentId ?? hub(ctx).id;
    const routes: Route[] = [];
    // The Beat that opens this Lock "by story": the first Beat for the first ring,
    // the last ordinary Beat for the deep Region.
    const storyBeat = region.kind === 'deep' ? regular[regular.length - 1]! : regular[0]!;

    for (const rt of template.routes) {
      const requires: Requirement[] = [];
      const values: Record<string, string> = { threat: ctx.threat };
      let ok = true;
      for (const need of rt.needs) {
        if (need === 'item') {
          const item = createItem(ctx, rng, rng.pick(rt.itemNames ?? ['key']), region.depth - 1);
          if (!item) ok = false;
          else {
            requires.push({ kind: 'item', id: item.id });
            values.item = item.name;
          }
        } else if (need === 'ally:any') {
          const pool = ctx.npcs.filter(
            (n) => !n.isAntagonist && regionById(ctx, n.homeRegionId).depth < region.depth,
          );
          if (!pool.length) ok = false;
          else {
            const npc = rng.pick(pool);
            requires.push({ kind: 'npc', id: npc.id }, { kind: 'ally', id: npc.id });
            values.npc = npc.name;
          }
        } else if (need === 'beat:any') {
          requires.push({ kind: 'beat', id: storyBeat.id });
        }
      }
      if (!ok) continue;
      routes.push({
        id: `${lockId}-route-${routes.length + 1}`,
        approach: rt.approach,
        text: fill(rt.text, values),
        regionId: parentId,
        requires,
      });
    }
    region.lockId = lockId;
    locks.push({ id: lockId, templateId: template.id, name: template.name, regionId: region.id, routes });
  }
  return locks;
}

// ---------------------------------------------------------------------------
// Encounters

function buildEncounters(ctx: Ctx, rng: Rng): Encounter[] {
  const encounters: Encounter[] = [];
  for (const region of ctx.regions) {
    const template = ctx.pack.regions.find((t) => t.id === region.templateId)!;
    const count = region.depth === 0 ? 1 : 2;
    for (const spot of rng.sample(template.encounterSpots, Math.min(count, template.encounterSpots.length))) {
      const size = rng.int(1, Math.min(3, 1 + region.depth));
      encounters.push({
        id: `encounter-${encounters.length + 1}`,
        regionId: region.id,
        spot,
        enemyIds: Array.from({ length: size }, () => rng.pick(template.enemies)),
        tier: region.depth,
      });
    }
  }
  return encounters;
}
