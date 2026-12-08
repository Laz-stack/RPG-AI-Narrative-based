/**
 * Solvability check on the Beat and Lock graph.
 *
 * Everything the player can gain (open Regions, key items, allies, completed
 * Beats) only ever grows, so reachability is a simple fixpoint: keep applying
 * every Route whose requirements are met until nothing changes, then see
 * whether the Final Beat was completed.
 *
 * Losing a Key NPC is the only thing that takes options away. The worst case
 * is losing them before anything else happens, so the robustness check removes
 * each Key NPC in turn from the start.
 */
import type { Route, RunSeed } from '../runSeed.js';

export interface Progress {
  openRegions: Set<string>;
  items: Set<string>;
  allies: Set<string>;
  beats: Set<string>;
}

export interface Scenario {
  /** Key NPCs that are dead, betrayed or otherwise unavailable. */
  unavailableNpcs?: ReadonlySet<string>;
  /** Forbid every `fight` Route (a pacifist Run). */
  noCombat?: boolean;
}

export function emptyProgress(seed: RunSeed): Progress {
  const hubs = seed.regions.filter((r) => r.lockId === null).map((r) => r.id);
  return { openRegions: new Set(hubs), items: new Set(), allies: new Set(), beats: new Set() };
}

export function cloneProgress(p: Progress): Progress {
  return {
    openRegions: new Set(p.openRegions),
    items: new Set(p.items),
    allies: new Set(p.allies),
    beats: new Set(p.beats),
  };
}

export function routeAvailable(route: Route, progress: Progress, scenario: Scenario): boolean {
  if (!progress.openRegions.has(route.regionId)) return false;
  if (scenario.noCombat && route.approach === 'fight') return false;
  const gone = scenario.unavailableNpcs;
  return route.requires.every((req) => {
    switch (req.kind) {
      case 'npc':
        return !gone?.has(req.id);
      case 'ally':
        return progress.allies.has(req.id) && !gone?.has(req.id);
      case 'item':
        return progress.items.has(req.id);
      case 'beat':
        return progress.beats.has(req.id);
    }
  });
}

/** Everything reachable from `start` under `scenario`. */
export function reachable(seed: RunSeed, scenario: Scenario = {}, start?: Progress): Progress {
  const p = start ? cloneProgress(start) : emptyProgress(seed);
  const gone = scenario.unavailableNpcs;
  let changed = true;
  while (changed) {
    changed = false;
    for (const lock of seed.locks) {
      if (p.openRegions.has(lock.regionId)) continue;
      if (lock.routes.some((r) => routeAvailable(r, p, scenario))) {
        p.openRegions.add(lock.regionId);
        changed = true;
      }
    }
    for (const item of seed.items) {
      if (!p.items.has(item.id) && p.openRegions.has(item.regionId)) {
        p.items.add(item.id);
        changed = true;
      }
    }
    for (const npc of seed.npcs) {
      if (!npc.favor || p.allies.has(npc.id) || gone?.has(npc.id)) continue;
      if (routeAvailable(npc.favor, p, scenario)) {
        p.allies.add(npc.id);
        changed = true;
      }
    }
    for (const beat of seed.beats) {
      if (p.beats.has(beat.id)) continue;
      if (beat.routes.some((r) => routeAvailable(r, p, scenario))) {
        p.beats.add(beat.id);
        changed = true;
      }
    }
  }
  return p;
}

export function finalBeatReachable(seed: RunSeed, scenario: Scenario = {}, start?: Progress): boolean {
  const final = seed.beats.find((b) => b.final);
  if (!final) return false;
  return reachable(seed, scenario, start).beats.has(final.id);
}

export interface SolvabilityReport {
  solvable: boolean;
  /** Key NPCs whose loss (death or Betrayal) would make the Run unwinnable. */
  fragileNpcIds: string[];
  /** Can the Run be finished without a single Fight? */
  pacifist: boolean;
  /** Beats that cannot be completed without combat. */
  combatOnlyBeatIds: string[];
}

export function checkSolvability(seed: RunSeed): SolvabilityReport {
  const solvable = finalBeatReachable(seed);
  const fragileNpcIds = seed.npcs
    .filter((n) => !n.isAntagonist)
    .filter((n) => !finalBeatReachable(seed, { unavailableNpcs: new Set([n.id]) }))
    .map((n) => n.id);
  const pacifistProgress = reachable(seed, { noCombat: true });
  const final = seed.beats.find((b) => b.final);
  const pacifist = final ? pacifistProgress.beats.has(final.id) : false;
  const combatOnlyBeatIds = seed.beats.filter((b) => !pacifistProgress.beats.has(b.id)).map((b) => b.id);
  return { solvable, fragileNpcIds, pacifist, combatOnlyBeatIds };
}
