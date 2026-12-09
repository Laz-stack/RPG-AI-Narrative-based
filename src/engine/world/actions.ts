/**
 * Player actions: what the player can do right now, and what doing it changes.
 *
 * `applyAction` is pure (it returns a new state). It never decides story
 * pacing; it reports Story ticks, and the Live Director reacts to them.
 * Fights are not resolved here: an action that starts a Fight leaves a
 * `pendingFight`, and the caller resolves it (combat engine, or a test stub)
 * with a `resolve-fight` action.
 */
import { enemyCountFor, levelFromBeats, scaledClassStats } from '../combat/stats.js';
import type { GenrePack } from '../content/loader.js';
import type { Approach } from '../content/schema.js';
import type { EventLibrary } from '../director/events.js';
import { chooseEnding, loadEndings } from '../endings.js';
import { Rng } from '../rng.js';
import type { Route, RunSeed } from '../runSeed.js';
import { effectiveSeed, routeUsableNow } from './progress.js';
import {
  addJournal,
  clamp,
  DEFEATS_FOR_BAD_ENDING,
  MAX_COMPANIONS,
  MINUTES_PER_DAY,
  PRESSURE_MAX,
  rememberForNpc,
  unavailableNpcs,
  type ChaseOrigin,
  type FightSource,
  type PendingChase,
  type PendingFight,
  type StoryTick,
  type WorldState,
} from './state.js';

export interface EngineContext {
  seed: RunSeed;
  pack: GenrePack;
  library: EventLibrary;
}

export interface FightResult {
  outcome: 'won' | 'lost' | 'fled';
  /** Real play minutes the Fight took. */
  minutes: number;
  /** Party members after the Fight. */
  party: { id: string; hp: number; resource: number }[];
}

export type Action =
  | { type: 'travel'; regionId: string }
  | { type: 'route'; routeId: string }
  | { type: 'chest'; itemId: string }
  | { type: 'encounter'; encounterId: string; approach: 'fight' | 'sneak' | 'talk' }
  | { type: 'recruit'; npcId: string }
  | { type: 'dismiss'; npcId: string }
  | { type: 'rest' }
  | { type: 'resolve-fight'; result: FightResult }
  /** `passed` is how many of the chase's taps landed. */
  | { type: 'resolve-chase'; passed: number }
  /** At the finale: settle the Run on one of the offered Endings. */
  | { type: 'choose-ending'; endingId: string };

export interface ActionOption {
  action: Action;
  label: string;
  /** For bots and menus: what this option is about. */
  tags: string[];
}

export interface ActionOutcome {
  state: WorldState;
  ticks: StoryTick[];
}

/** Real play minutes each kind of action takes, for pacing estimates. */
export const ACTION_MINUTES = {
  travel: 0.9,
  route: 1.75,
  chest: 0.5,
  encounterAvoid: 0.75,
  recruit: 0.5,
  rest: 2,
} as const;

export function runtimeRng(state: WorldState, label: string): Rng {
  return new Rng(`${state.seedCode}/rt/${state.clock.tick}/${state.journal.length}/${state.clock.minutes}/${label}`);
}

// ---------------------------------------------------------------------------
// Lookups

export type RouteOwner = { kind: 'beat' | 'lock' | 'favor'; id: string };

export function allRoutesNow(seed: RunSeed, state: WorldState): { route: Route; owner: RouteOwner }[] {
  const eff = effectiveSeed(seed, state);
  const out: { route: Route; owner: RouteOwner }[] = [];
  for (const b of eff.beats) {
    if (state.beats.includes(b.id)) continue;
    for (const r of b.routes) out.push({ route: r, owner: { kind: 'beat', id: b.id } });
  }
  for (const l of eff.locks) {
    if (state.openRegions.includes(l.regionId)) continue;
    for (const r of l.routes) out.push({ route: r, owner: { kind: 'lock', id: l.id } });
  }
  for (const n of eff.npcs) {
    if (n.favor && !state.allies.includes(n.id)) out.push({ route: n.favor, owner: { kind: 'favor', id: n.id } });
  }
  return out;
}

function findRoute(seed: RunSeed, state: WorldState, routeId: string) {
  return allRoutesNow(seed, state).find((x) => x.route.id === routeId);
}

export function currentBeat(seed: RunSeed, state: WorldState) {
  return seed.beats.find((b) => !state.beats.includes(b.id)) ?? null;
}

function adjacentRegions(seed: RunSeed, regionId: string): string[] {
  const region = seed.regions.find((r) => r.id === regionId)!;
  const children = seed.regions.filter((r) => r.parentId === regionId).map((r) => r.id);
  return region.parentId ? [region.parentId, ...children] : children;
}

function activeEncounterHere(state: WorldState) {
  return state.encounters.find((e) => e.regionId === state.location && e.status === 'active');
}

function npcName(seed: RunSeed, id: string): string {
  return seed.npcs.find((n) => n.id === id)?.name ?? id;
}

// ---------------------------------------------------------------------------
// Available actions

export function availableActions(ctx: EngineContext, state: WorldState): ActionOption[] {
  const { seed } = ctx;
  if (state.status.kind !== 'playing') return [];
  if (state.pendingFight || state.pendingChase) return []; // Resolve the Fight or chase first.
  const options: ActionOption[] = [];
  const regionName = (id: string) => seed.regions.find((r) => r.id === id)!.name;

  for (const id of adjacentRegions(seed, state.location)) {
    if (state.openRegions.includes(id)) {
      options.push({ action: { type: 'travel', regionId: id }, label: `Travel to ${regionName(id)}`, tags: ['travel'] });
    }
  }

  const blocker = activeEncounterHere(state);
  if (blocker) {
    const names = blocker.enemyIds.map((e) => ctx.pack.enemies.find((x) => x.id === e)?.name ?? e).join(', ');
    for (const approach of ['fight', 'sneak', 'talk'] as const) {
      const verb = approach === 'fight' ? 'Fight' : approach === 'sneak' ? 'Sneak past' : 'Talk your way past';
      options.push({
        action: { type: 'encounter', encounterId: blocker.id, approach },
        label: `${verb} the enemies at ${blocker.spot} (${names})`,
        tags: ['encounter', approach],
      });
    }
    return options; // Enemies block everything else here.
  }

  for (const { route, owner } of allRoutesNow(seed, state)) {
    if (!routeUsableNow(route, state)) continue;
    const prefix = owner.kind === 'beat' ? 'Story' : owner.kind === 'lock' ? 'Lock' : `Favor for ${npcName(seed, owner.id)}`;
    options.push({
      action: { type: 'route', routeId: route.id },
      label: `${prefix}: [${route.approach}] ${route.text}`,
      tags: ['route', owner.kind, route.approach, ...(route.finale ? ['finale', route.finale] : [])],
    });
  }

  for (const item of seed.items) {
    if (item.regionId === state.location && !state.items.includes(item.id)) {
      options.push({ action: { type: 'chest', itemId: item.id }, label: `Search the ${item.spot} (${item.name})`, tags: ['chest'] });
    }
  }

  const gone = unavailableNpcs(state);
  const partySize = state.party.length;
  for (const npc of seed.npcs) {
    const s = state.npcs[npc.id]!;
    if (gone.has(npc.id)) continue;
    if (s.inParty) {
      options.push({ action: { type: 'dismiss', npcId: npc.id }, label: `Part ways with ${npc.name}`, tags: ['dismiss'] });
    } else if (
      npc.classId &&
      s.regionId === state.location &&
      state.allies.includes(npc.id) &&
      partySize < 1 + MAX_COMPANIONS
    ) {
      const cls = ctx.pack.classes.find((c) => c.id === npc.classId)!;
      options.push({ action: { type: 'recruit', npcId: npc.id }, label: `Ask ${npc.name} (${cls.name}) to join you`, tags: ['recruit'] });
    }
  }

  options.push({ action: { type: 'rest' }, label: 'Rest until morning (time passes)', tags: ['rest'] });
  return options;
}

// ---------------------------------------------------------------------------
// Applying actions

export function applyAction(ctx: EngineContext, prev: WorldState, action: Action): ActionOutcome {
  const state = structuredClone(prev);
  const ticks: StoryTick[] = [];
  if (state.status.kind === 'ended') throw new Error('The Run has ended');

  if (action.type === 'choose-ending') {
    return { state: chooseEnding(ctx, prev, action.endingId, loadEndings(ctx.seed.genre)), ticks };
  }
  if (action.type === 'resolve-fight') {
    resolveFight(ctx, state, action.result, ticks);
  } else if (action.type === 'resolve-chase') {
    resolveChase(ctx, state, action.passed, ticks);
  } else {
    if (state.pendingFight) throw new Error('A Fight is in progress; resolve it first');
    if (state.pendingChase) throw new Error('A chase is in progress; resolve it first');
    if (state.status.kind !== 'playing') throw new Error(`Cannot act during ${state.status.kind}`);
    const legal = availableActions(ctx, state).some((o) => sameAction(o.action, action));
    if (!legal) throw new Error(`Action not available now: ${JSON.stringify(action)}`);
    switch (action.type) {
      case 'travel':
        travel(ctx, state, action.regionId, ticks);
        break;
      case 'route':
        attemptRoute(ctx, state, action.routeId, ticks);
        break;
      case 'chest': {
        const item = ctx.seed.items.find((i) => i.id === action.itemId)!;
        state.items.push(item.id);
        addJournal(state, 'story', `You found the ${item.name}.`);
        advanceTime(state, ACTION_MINUTES.chest, ticks);
        break;
      }
      case 'encounter':
        handleEncounter(ctx, state, action.encounterId, action.approach, ticks);
        break;
      case 'recruit':
        recruit(ctx, state, action.npcId);
        advanceTime(state, ACTION_MINUTES.recruit, ticks);
        break;
      case 'dismiss':
        dismiss(state, action.npcId);
        break;
      case 'rest':
        rest(state, ticks);
        break;
    }
  }
  state.clock.tick += ticks.length > 0 ? 1 : 0;
  state.ledger.peakPressure = Math.max(state.ledger.peakPressure, state.pressure);
  return { state, ticks };
}

function sameAction(a: Action, b: Action): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function advanceTime(state: WorldState, minutes: number, ticks: StoryTick[]): void {
  state.clock.minutes = Math.round((state.clock.minutes + minutes) * 100) / 100;
  const dayByClock = 1 + Math.floor(state.clock.minutes / MINUTES_PER_DAY);
  if (dayByClock > state.clock.day) {
    state.clock.day = dayByClock;
    ticks.push({ kind: 'days-passed' });
  }
}

function travel(ctx: EngineContext, state: WorldState, regionId: string, ticks: StoryTick[]): void {
  state.location = regionId;
  const region = ctx.seed.regions.find((r) => r.id === regionId)!;
  if (!state.visitedRegions.includes(regionId)) {
    state.visitedRegions.push(regionId);
    ticks.push({ kind: 'region-entered', subject: regionId });
    addJournal(state, 'story', `You reach ${region.name}: ${region.description} (${region.scenery})`);
  }
  // Companions travel with you.
  for (const m of state.party) if (m.id !== 'player') state.npcs[m.id]!.regionId = regionId;
  advanceTime(state, ACTION_MINUTES.travel, ticks);
}

function rest(state: WorldState, ticks: StoryTick[]): void {
  for (const m of state.party) {
    m.hp = m.maxHp;
    m.resource = m.maxResource;
  }
  state.pressure = clamp(state.pressure + 1, 0, PRESSURE_MAX);
  state.clock.minutes = Math.round((state.clock.minutes + ACTION_MINUTES.rest) * 100) / 100;
  state.clock.day += 1;
  ticks.push({ kind: 'days-passed' });
  addJournal(state, 'system', 'You rest. The party recovers, but time passes and the threat grows.');
}

function recruit(ctx: EngineContext, state: WorldState, npcId: string): void {
  const npc = ctx.seed.npcs.find((n) => n.id === npcId)!;
  const cls = ctx.pack.classes.find((c) => c.id === npc.classId)!;
  const stats = scaledClassStats(cls, levelFromBeats(state.beats.length));
  state.party.push({ id: npc.id, classId: cls.id, hp: stats.maxHp, maxHp: stats.maxHp, resource: stats.maxResource, maxResource: stats.maxResource });
  state.npcs[npc.id]!.inParty = true;
  rememberForNpc(state, npc.id, 'joined the party');
  addJournal(state, 'story', `${npc.name} joins you as a ${cls.name}.`);
}

function dismiss(state: WorldState, npcId: string): void {
  state.party = state.party.filter((m) => m.id !== npcId);
  const npc = state.npcs[npcId];
  if (npc) {
    npc.inParty = false;
    npc.regionId = state.location;
  }
}

/** Re-scale party strength after story progress (a level per Beat). */
function rescaleParty(ctx: EngineContext, state: WorldState): void {
  const level = levelFromBeats(state.beats.length);
  for (const m of state.party) {
    const cls = ctx.pack.classes.find((c) => c.id === m.classId)!;
    const s = scaledClassStats(cls, level);
    const gained = s.maxHp - m.maxHp;
    m.maxHp = s.maxHp;
    m.hp = clamp(m.hp + Math.max(0, gained), 0, m.maxHp);
    m.maxResource = s.maxResource;
  }
}

// ---------------------------------------------------------------------------
// Routes

function attemptRoute(ctx: EngineContext, state: WorldState, routeId: string, ticks: StoryTick[]): void {
  const found = findRoute(ctx.seed, state, routeId)!;
  const { route } = found;
  const region = ctx.seed.regions.find((r) => r.id === route.regionId)!;

  if (route.approach === 'fight') {
    if (route.finale === 'fight') {
      const antagonist = ctx.seed.npcs.find((n) => n.isAntagonist)!;
      state.pendingFight = makeFight(ctx, state, { kind: 'finale', routeId }, region.id, {
        // The Antagonist brings one guard per Companion.
        size: state.party.length - 1,
        tierBonus: 0,
        decisive: true,
        bossNpcIds: [antagonist.id],
        bossClassIds: [ctx.seed.antagonist.classId],
      });
      addJournal(state, 'fight', `You face ${antagonist.name}, ${ctx.seed.antagonist.title}, at last.`);
    } else {
      state.pendingFight = makeFight(ctx, state, { kind: 'route', routeId }, region.id, {
        size: enemyCountFor(state.party.length, runtimeRng(state, 'route-size').int(0, 1)),
        tierBonus: 0,
      });
      addJournal(state, 'fight', route.text);
    }
    return;
  }

  advanceTime(state, ACTION_MINUTES.route, ticks);
  if (route.approach === 'sneak' || route.approach === 'steal') {
    const chance = 0.12 + 0.03 * state.pressure;
    if (runtimeRng(state, 'complication').chance(chance)) {
      // Spotted: run for it. Losing the chase means the Fight.
      state.pendingChase = makeChase(ctx, state, 'escape', { kind: 'route', routeId }, region.id);
      addJournal(state, 'fight', `You are spotted while trying to ${lowerFirst(route.text)}. Run!`);
      return;
    }
  }
  completeRoute(ctx, state, routeId, route.approach, ticks);
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

export function completeRoute(
  ctx: EngineContext,
  state: WorldState,
  routeId: string,
  approach: Approach,
  ticks: StoryTick[],
): void {
  const found = findRoute(ctx.seed, state, routeId);
  if (!found) return; // Already completed by other means.
  const { route, owner } = found;
  state.ledger.approaches[approach] += 1;

  for (const req of route.requires) {
    if (req.kind !== 'npc') continue;
    const npc = state.npcs[req.id]!;
    if (approach === 'talk' || approach === 'read') npc.trust = clamp(npc.trust + 1, -3, 5);
    if (approach === 'steal') npc.trust = clamp(npc.trust - 1, -3, 5);
    rememberForNpc(state, req.id, `you ${approach === 'steal' ? 'stole from them' : 'worked with them'}: ${route.text}`);
  }

  if (owner.kind === 'favor') {
    state.allies.push(owner.id);
    const npc = state.npcs[owner.id]!;
    npc.trust = Math.max(npc.trust, 3);
    rememberForNpc(state, owner.id, `you did them a favor: ${route.text}`);
    addJournal(state, 'story', `${npcName(ctx.seed, owner.id)} trusts you now.`);
    return;
  }

  if (owner.kind === 'lock') {
    const lock = ctx.seed.locks.find((l) => l.id === owner.id)!;
    state.openRegions.push(lock.regionId);
    const region = ctx.seed.regions.find((r) => r.id === lock.regionId)!;
    addJournal(state, 'story', `The way to ${region.name} is open: ${route.text}.`);
    return;
  }

  const beat = ctx.seed.beats.find((b) => b.id === owner.id)!;
  state.beats.push(beat.id);
  state.ledger.beatApproaches[beat.id] = approach;
  state.director.ticksSinceProgress = 0;
  state.director.minutesAtLastProgress = state.clock.minutes;
  if (beat.revealsFactId && !state.knownFacts.includes(beat.revealsFactId)) {
    state.knownFacts.push(beat.revealsFactId);
    const clue = ctx.seed.facts.find((f) => f.id === beat.revealsFactId)!;
    addJournal(state, 'clue', clue.text);
  }
  addJournal(state, 'story', `${beat.title}: done.`);
  rescaleParty(ctx, state);
  ticks.push({ kind: 'beat-complete', subject: beat.id });
  if (beat.final) {
    const finale = route.finale ?? 'confront';
    state.status = { kind: 'finale', routeId: route.id, finale };
    state.ledger.finaleRoute = finale;
    state.ledger.finalParty = state.party.filter((m) => m.id !== 'player').map((m) => m.id);
    // The whole Truth comes out at the end, however the player got there.
    if (!state.knownFacts.includes(ctx.seed.truth.revealFactId)) {
      state.knownFacts.push(ctx.seed.truth.revealFactId);
      addJournal(state, 'clue', ctx.seed.facts.find((f) => f.id === ctx.seed.truth.revealFactId)!.text);
    }
  }
}

// ---------------------------------------------------------------------------
// Encounters and Fights

function handleEncounter(
  ctx: EngineContext,
  state: WorldState,
  encounterId: string,
  approach: 'fight' | 'sneak' | 'talk',
  ticks: StoryTick[],
): void {
  const enc = state.encounters.find((e) => e.id === encounterId)!;
  if (approach === 'fight') {
    state.pendingFight = {
      id: `fight-${state.ledger.fightsWon + state.ledger.fightsLost + 1}`,
      source: { kind: 'encounter', encounterId },
      enemyIds: [...enc.enemyIds],
      bossNpcIds: [],
      bossClassIds: [],
      tier: enc.tier + (state.flags.includes('threat-broke') ? 1 : 0),
      decisive: false,
      regionId: enc.regionId,
    };
    return;
  }
  advanceTime(state, ACTION_MINUTES.encounterAvoid, ticks);
  const base = approach === 'sneak' ? 0.65 : 0.5;
  const chance = clamp(base - 0.04 * state.pressure - 0.08 * (enc.enemyIds.length - 1), 0.15, 0.9);
  if (runtimeRng(state, `avoid-${encounterId}`).chance(chance)) {
    enc.status = 'avoided';
    state.ledger.fightsAvoided += 1;
    state.ledger.approaches[approach] += 1;
    addJournal(state, 'fight', approach === 'sneak' ? `You slip past the enemies at ${enc.spot}.` : `You talk your way past the enemies at ${enc.spot}.`);
    return;
  }
  if (approach === 'sneak') {
    // Seen: there is still a chance to outrun them.
    addJournal(state, 'fight', `The enemies at ${enc.spot} see you. Run!`);
    state.pendingChase = makeChase(ctx, state, 'escape', { kind: 'encounter', encounterId }, enc.regionId);
    return;
  }
  addJournal(state, 'fight', `It doesn't work. The enemies at ${enc.spot} attack.`);
  state.pendingFight = encounterFight(state, encounterId);
}

function encounterFight(state: WorldState, encounterId: string): PendingFight {
  const enc = state.encounters.find((e) => e.id === encounterId)!;
  return {
    id: `fight-${state.ledger.fightsWon + state.ledger.fightsLost + 1}`,
    source: { kind: 'encounter', encounterId },
    enemyIds: [...enc.enemyIds],
    bossNpcIds: [],
    bossClassIds: [],
    tier: enc.tier + (state.flags.includes('threat-broke') ? 1 : 0),
    decisive: false,
    regionId: enc.regionId,
  };
}

// ---------------------------------------------------------------------------
// Chases

/** Taps in a chase and how many must land. */
export const CHASE = { steps: 3, need: 2, minutes: 0.5 } as const;

export function makeChase(ctx: EngineContext, state: WorldState, mode: PendingChase['mode'], origin: ChaseOrigin, regionId: string): PendingChase {
  const region = ctx.seed.regions.find((r) => r.id === regionId)!;
  return {
    id: `chase-${state.clock.tick}-${state.journal.length}`,
    mode,
    origin,
    steps: CHASE.steps,
    need: CHASE.need,
    beatsDone: state.beats.length,
    tier: region.depth + (state.flags.includes('threat-broke') ? 1 : 0),
    regionId,
  };
}

function resolveChase(ctx: EngineContext, state: WorldState, passed: number, ticks: StoryTick[]): void {
  const chase = state.pendingChase;
  if (!chase) throw new Error('No chase to resolve');
  if (!Number.isInteger(passed) || passed < 0 || passed > chase.steps) throw new Error(`Bad chase result ${passed}`);
  state.pendingChase = null;
  const won = passed >= chase.need;
  advanceTime(state, CHASE.minutes, ticks);
  const o = chase.origin;
  switch (o.kind) {
    case 'encounter': {
      const enc = state.encounters.find((e) => e.id === o.encounterId)!;
      if (won) {
        enc.status = 'avoided';
        state.ledger.fightsAvoided += 1;
        state.ledger.approaches.sneak += 1;
        addJournal(state, 'fight', `You outrun the enemies at ${enc.spot} and lose them.`);
      } else {
        addJournal(state, 'fight', `The enemies at ${enc.spot} run you down.`);
        state.pendingFight = encounterFight(state, o.encounterId);
      }
      break;
    }
    case 'route': {
      const found = findRoute(ctx.seed, state, o.routeId);
      if (!found) break;
      if (won) {
        addJournal(state, 'story', 'You get away clean.');
        completeRoute(ctx, state, o.routeId, found.route.approach, ticks);
      } else {
        addJournal(state, 'fight', 'They catch you before you are clear.');
        state.pendingFight = makeFight(ctx, state, { kind: 'complication', routeId: o.routeId }, chase.regionId, {
          size: enemyCountFor(state.party.length, runtimeRng(state, 'complication-size').int(-1, 0)),
          tierBonus: 0,
        });
      }
      break;
    }
    case 'event': {
      if (o.stakes === 'supplies') {
        if (won) {
          for (const m of state.party) {
            m.resource = clamp(Math.round(m.resource + m.maxResource * 0.5), 0, m.maxResource);
            m.hp = clamp(Math.round(m.hp + m.maxHp * 0.15), 0, m.maxHp);
          }
          addJournal(state, 'story', 'You catch the thief and take back your supplies, with a little of theirs.');
        } else {
          for (const m of state.party) m.resource = clamp(Math.round(m.resource - m.maxResource * 0.3), 0, m.maxResource);
          addJournal(state, 'story', 'The thief is gone into the stilts, and your supplies with them.');
        }
      } else {
        const unknown = ctx.seed.truth.clueFactIds.filter((f) => !state.knownFacts.includes(f));
        if (won && unknown.length) {
          state.knownFacts.push(unknown[0]!);
          addJournal(state, 'story', 'You corner them at last. Out of breath, they tell you what they saw.');
          addJournal(state, 'clue', ctx.seed.facts.find((f) => f.id === unknown[0])!.text);
        } else {
          addJournal(state, 'story', 'They are faster than you. Whatever they knew is gone with them.');
        }
      }
      break;
    }
  }
}

export function makeFight(
  ctx: EngineContext,
  state: WorldState,
  source: FightSource,
  regionId: string,
  opts: { size: number; tierBonus: number; decisive?: boolean; bossNpcIds?: string[]; bossClassIds?: string[] },
): PendingFight {
  const region = ctx.seed.regions.find((r) => r.id === regionId)!;
  const template = ctx.pack.regions.find((t) => t.id === region.templateId)!;
  const rng = runtimeRng(state, `fight-${source.kind}`);
  return {
    id: `fight-${state.ledger.fightsWon + state.ledger.fightsLost + 1}`,
    source,
    enemyIds: Array.from({ length: opts.size }, () => rng.pick(template.enemies)),
    bossNpcIds: opts.bossNpcIds ?? [],
    bossClassIds: opts.bossClassIds ?? [],
    tier: region.depth + opts.tierBonus + (state.flags.includes('threat-broke') ? 1 : 0),
    decisive: opts.decisive ?? false,
    regionId,
  };
}

function resolveFight(ctx: EngineContext, state: WorldState, result: FightResult, ticks: StoryTick[]): void {
  const fight = state.pendingFight;
  if (!fight) throw new Error('No Fight to resolve');
  if (result.outcome === 'fled' && fight.decisive) throw new Error('Cannot flee a decisive Fight');
  state.pendingFight = null;
  for (const r of result.party) {
    const m = state.party.find((p) => p.id === r.id);
    if (m) {
      m.hp = clamp(Math.round(r.hp), 0, m.maxHp);
      m.resource = clamp(Math.round(r.resource), 0, m.maxResource);
    }
  }
  advanceTime(state, result.minutes, ticks);

  if (result.outcome === 'won') {
    state.ledger.fightsWon += 1;
    state.director.recentDefeats = Math.max(0, state.director.recentDefeats - 1);
    // A downed ally gets back up after a won Fight.
    for (const m of state.party) m.hp = Math.max(m.hp, Math.round(m.maxHp * 0.25));
    switch (fight.source.kind) {
      case 'encounter': {
        const enc = state.encounters.find((e) => e.id === (fight.source as { encounterId: string }).encounterId)!;
        enc.status = 'cleared';
        state.ledger.approaches.fight += 1;
        addJournal(state, 'fight', `You win the fight at ${enc.spot}.`);
        break;
      }
      case 'route':
      case 'finale':
        completeRoute(ctx, state, fight.source.routeId, 'fight', ticks);
        break;
      case 'complication': {
        const found = findRoute(ctx.seed, state, fight.source.routeId);
        if (found) completeRoute(ctx, state, fight.source.routeId, found.route.approach, ticks);
        state.ledger.approaches.fight += 1;
        break;
      }
      case 'betrayal': {
        const npc = state.npcs[fight.source.npcId]!;
        npc.alive = false;
        state.ledger.deaths.push(fight.source.npcId);
        state.ledger.approaches.fight += 1;
        addJournal(state, 'fight', `${npcName(ctx.seed, fight.source.npcId)} falls.`);
        break;
      }
      case 'event':
        state.ledger.approaches.fight += 1;
        addJournal(state, 'fight', 'You fight them off.');
        break;
    }
    return;
  }

  if (result.outcome === 'fled') {
    state.ledger.fightsAvoided += 1;
    retreat(ctx, state);
    addJournal(state, 'fight', 'You break away and fall back.');
    return;
  }

  // Lost.
  state.ledger.fightsLost += 1;
  state.director.recentDefeats += 1;
  ticks.push({ kind: 'fight-lost' });
  if (fight.decisive || state.ledger.fightsLost >= DEFEATS_FOR_BAD_ENDING) {
    state.status = { kind: 'ended', endingId: fight.decisive ? 'fallen-at-the-end' : 'worn-down' };
    addJournal(state, 'story', fight.decisive ? 'You fall at the last step.' : 'One defeat too many. The coast is lost.');
    return;
  }
  applySetback(ctx, state);
}

/** The cost of losing an ordinary Fight. The Run continues. */
function applySetback(ctx: EngineContext, state: WorldState): void {
  state.pressure = clamp(state.pressure + 1, 0, PRESSURE_MAX);
  for (const m of state.party) m.hp = Math.max(m.hp, Math.round(m.maxHp * 0.3));
  const companions = state.party.filter((m) => m.id !== 'player');
  if (companions.length) {
    const who = runtimeRng(state, 'setback').pick(companions);
    const npc = state.npcs[who.id]!;
    npc.trust = clamp(npc.trust - 1, -3, 5);
    rememberForNpc(state, who.id, 'you led them into a defeat');
  }
  retreat(ctx, state);
  addJournal(state, 'fight', 'You are beaten and drag yourselves back. The threat grows while you recover.');
}

function retreat(ctx: EngineContext, state: WorldState): void {
  const region = ctx.seed.regions.find((r) => r.id === state.location)!;
  if (region.parentId) {
    state.location = region.parentId;
    for (const m of state.party) if (m.id !== 'player') state.npcs[m.id]!.regionId = region.parentId;
  }
}
