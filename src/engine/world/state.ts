/**
 * World state: every current fact of a Run, and the only source of truth for
 * the story. Plain JSON (no Sets or Maps) so it can be autosaved as-is.
 */
import type { Approach } from '../content/schema.js';
import type { Route, RunSeed } from '../runSeed.js';

export const WORLD_STATE_VERSION = 1;
export const PRESSURE_MAX = 10;
export const MAX_COMPANIONS = 2;
export const DEFEATS_FOR_BAD_ENDING = 3;
/** Real play minutes per in-game day. */
export const MINUTES_PER_DAY = 6;

export interface NpcState {
  alive: boolean;
  /** Turned against the player (Betrayal). */
  betrayed: boolean;
  /** True form revealed. */
  revealed: boolean;
  /** -3 (hostile) to 5 (devoted). 3 or more means they trust you (an ally). */
  trust: number;
  /** 0 to 5: how much they fear you. */
  fear: number;
  regionId: string;
  inParty: boolean;
  /** Short summaries of the last notable events this NPC witnessed or heard of. */
  memory: string[];
}

export interface FactionState {
  /** -3 (at war with you) to 3 (sworn to you). */
  stance: number;
}

export interface EncounterState {
  id: string;
  regionId: string;
  spot: string;
  enemyIds: string[];
  tier: number;
  status: 'active' | 'cleared' | 'avoided';
  /** Added by the Director (an ambush) rather than placed by the Run Seed. */
  dynamic: boolean;
}

/** A Route added during the Run (a recovery Route, or a relief Route the Director opens). */
export interface ExtraRoute {
  owner: { kind: 'beat' | 'lock'; id: string };
  route: Route;
  reason: 'recovery' | 'relief';
}

export interface PartyMember {
  /** `player` or a Key NPC id. */
  id: string;
  classId: string;
  hp: number;
  maxHp: number;
  resource: number;
  maxResource: number;
}

export type FightSource =
  | { kind: 'encounter'; encounterId: string }
  | { kind: 'route'; routeId: string }
  | { kind: 'complication'; routeId: string }
  | { kind: 'event'; eventId: string }
  | { kind: 'betrayal'; npcId: string }
  | { kind: 'finale'; routeId: string };

export interface PendingFight {
  id: string;
  source: FightSource;
  enemyIds: string[];
  /** Enemy Key NPCs fighting in their Class or True form (Betrayal, finale). */
  bossNpcIds: string[];
  /** Use this Class for the boss instead of the NPC's own (True form, Antagonist). */
  bossClassIds: string[];
  tier: number;
  /** Losing this Fight ends the Run with a bad Ending. */
  decisive: boolean;
  regionId: string;
}

/** Why a chase started, and so what winning or losing it means. */
export type ChaseOrigin =
  /** Spotted sneaking past an Encounter: escape, or fight them. */
  | { kind: 'encounter'; encounterId: string }
  /** Spotted on a sneak or steal Route: escape and finish it, or fight. */
  | { kind: 'route'; routeId: string }
  /** An Event: someone runs with your supplies or a clue; catch them. */
  | { kind: 'event'; eventId: string; stakes: 'supplies' | 'clue' };

export interface PendingChase {
  id: string;
  /** Escaping pursuers, or pursuing someone. */
  mode: 'escape' | 'pursue';
  origin: ChaseOrigin;
  /** Taps in the chase, and how many must land. */
  steps: number;
  need: number;
  /** Story progress and depth when it began; they set timing difficulty. */
  beatsDone: number;
  tier: number;
  regionId: string;
}

export interface RunLedger {
  approaches: Record<Approach, number>;
  fightsWon: number;
  fightsLost: number;
  fightsAvoided: number;
  /** Key NPC ids, in order of death. */
  deaths: string[];
  betrayals: string[];
  /** Beat id -> the Approach that completed it. */
  beatApproaches: Record<string, Approach>;
  /** Highest Pressure clock value reached. */
  peakPressure: number;
  /** Key NPC ids who were in the party at the end. */
  finalParty: string[];
  /** How the Final Beat was reached. */
  finaleRoute: 'fight' | 'confront' | 'prepared' | 'ritual' | null;
}

export interface DirectorMemory {
  lastMajorTick: number;
  lastMajorMinute: number;
  ticksSinceProgress: number;
  minutesAtLastProgress: number;
  /** Lost Fights recently (decays as the player recovers). */
  recentDefeats: number;
  history: { tick: number; minute: number; eventId: string; major: boolean }[];
}

export interface JournalEntry {
  minute: number;
  text: string;
  kind: 'story' | 'event' | 'rumor' | 'clue' | 'fight' | 'system';
}

export type RunStatus =
  | { kind: 'playing' }
  /** The Final Beat was reached by this Route; the Ending is chosen next. */
  | { kind: 'finale'; routeId: string; finale: NonNullable<Route['finale']> }
  | { kind: 'ended'; endingId: string };

export interface WorldState {
  version: typeof WORLD_STATE_VERSION;
  seedCode: string;
  status: RunStatus;
  clock: { minutes: number; day: number; tick: number };
  pressure: number;
  location: string;
  visitedRegions: string[];
  openRegions: string[];
  items: string[];
  allies: string[];
  beats: string[];
  knownFacts: string[];
  npcs: Record<string, NpcState>;
  factions: Record<string, FactionState>;
  encounters: EncounterState[];
  extraRoutes: ExtraRoute[];
  party: PartyMember[];
  pendingFight: PendingFight | null;
  /** Optional so saves from before chases still load. */
  pendingChase?: PendingChase | null;
  flags: string[];
  ledger: RunLedger;
  director: DirectorMemory;
  journal: JournalEntry[];
}

/** What wakes the Live Director. `fight-lost` is an addition to the spec's list, so struggling is noticed at once. */
export type TickKind =
  | 'beat-complete'
  | 'npc-died'
  | 'npc-changed-sides'
  | 'region-entered'
  | 'days-passed'
  | 'fight-lost';

export interface StoryTick {
  kind: TickKind;
  /** Beat, NPC or Region id, when relevant. */
  subject?: string;
}

export function startRun(seed: RunSeed, player: { hp: number; resource: number }): WorldState {
  const hub = seed.regions.find((r) => r.depth === 0)!;
  const npcs: Record<string, NpcState> = {};
  for (const n of seed.npcs) {
    npcs[n.id] = {
      alive: true,
      betrayed: false,
      revealed: false,
      trust: n.isAntagonist ? 1 : 0,
      fear: 0,
      regionId: n.homeRegionId,
      inParty: false,
      memory: [],
    };
  }
  const factions: Record<string, FactionState> = {};
  for (const f of seed.factions) factions[f.id] = { stance: 0 };

  return {
    version: WORLD_STATE_VERSION,
    seedCode: seed.seedCode,
    status: { kind: 'playing' },
    clock: { minutes: 0, day: 1, tick: 0 },
    pressure: 1,
    location: hub.id,
    visitedRegions: [hub.id],
    openRegions: seed.regions.filter((r) => r.lockId === null).map((r) => r.id),
    items: [],
    allies: [],
    beats: [],
    knownFacts: [],
    npcs,
    factions,
    encounters: seed.encounters.map((e) => ({ ...e, status: 'active', dynamic: false })),
    extraRoutes: [],
    party: [
      {
        id: 'player',
        classId: seed.playerClassId,
        hp: player.hp,
        maxHp: player.hp,
        resource: player.resource,
        maxResource: player.resource,
      },
    ],
    pendingFight: null,
    pendingChase: null,
    flags: [],
    ledger: {
      approaches: { talk: 0, sneak: 0, steal: 0, read: 0, fight: 0 },
      fightsWon: 0,
      fightsLost: 0,
      fightsAvoided: 0,
      deaths: [],
      betrayals: [],
      beatApproaches: {},
      peakPressure: 1,
      finalParty: [],
      finaleRoute: null,
    },
    director: {
      lastMajorTick: -99,
      lastMajorMinute: -99,
      ticksSinceProgress: 0,
      minutesAtLastProgress: 0,
      recentDefeats: 0,
      history: [],
    },
    journal: [{ minute: 0, kind: 'story', text: `${seed.finale.title}. ${seed.finale.brief}` }],
  };
}

/** Key NPCs who can no longer help: dead, betrayed or departed. */
export function unavailableNpcs(state: WorldState): Set<string> {
  return new Set(
    Object.entries(state.npcs)
      .filter(([, n]) => !n.alive || n.betrayed)
      .map(([id]) => id),
  );
}

export function addJournal(state: WorldState, kind: JournalEntry['kind'], text: string): void {
  state.journal.push({ minute: Math.round(state.clock.minutes * 10) / 10, kind, text });
}

export function rememberForNpc(state: WorldState, npcId: string, memory: string, limit = 5): void {
  const npc = state.npcs[npcId];
  if (!npc) return;
  npc.memory.push(memory);
  if (npc.memory.length > limit) npc.memory.splice(0, npc.memory.length - limit);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
