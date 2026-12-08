/**
 * Runtime reachability: the solvability check applied to a Run in progress,
 * and the recovery that keeps the "never a dead end" promise.
 */
import type { Route, RunSeed } from '../runSeed.js';
import {
  reachable,
  routeAvailable,
  type Progress,
  type Scenario,
} from '../validate/solvability.js';
import { unavailableNpcs, type ExtraRoute, type WorldState } from './state.js';

/** The Run Seed with every Route the Director added during the Run merged in. */
export function effectiveSeed(seed: RunSeed, state: WorldState): RunSeed {
  if (state.extraRoutes.length === 0) return seed;
  const forOwner = (kind: 'beat' | 'lock', id: string) =>
    state.extraRoutes.filter((x) => x.owner.kind === kind && x.owner.id === id).map((x) => x.route);
  return {
    ...seed,
    beats: seed.beats.map((b) => ({ ...b, routes: [...b.routes, ...forOwner('beat', b.id)] })),
    locks: seed.locks.map((l) => ({ ...l, routes: [...l.routes, ...forOwner('lock', l.id)] })),
  };
}

export function progressOf(state: WorldState): Progress {
  return {
    openRegions: new Set(state.openRegions),
    items: new Set(state.items),
    allies: new Set(state.allies),
    beats: new Set(state.beats),
  };
}

export function runtimeScenario(state: WorldState, extra: Scenario = {}): Scenario {
  const gone = unavailableNpcs(state);
  for (const id of extra.unavailableNpcs ?? []) gone.add(id);
  return { ...extra, unavailableNpcs: gone };
}

export function finalReachableNow(seed: RunSeed, state: WorldState, extra: Scenario = {}): boolean {
  const eff = effectiveSeed(seed, state);
  const final = eff.beats.find((b) => b.final)!;
  return reachable(eff, runtimeScenario(state, extra), progressOf(state)).beats.has(final.id);
}

/** A Route is usable right now: requirements met, and the player is standing in its Region. */
export function routeUsableNow(route: Route, state: WorldState): boolean {
  return route.regionId === state.location && routeAvailable(route, progressOf(state), runtimeScenario(state));
}

/**
 * If the Run can no longer reach its Final Beat, add the smallest set of
 * recovery Routes that restores a path: a missed Beat comes back in a harder
 * form (a fight with no other requirements), never as a dead end.
 * Returns the Routes added.
 */
export function recoverIfStuck(seed: RunSeed, state: WorldState): ExtraRoute[] {
  const added: ExtraRoute[] = [];
  for (let guard = 0; guard < 12 && !finalReachableNow(seed, state); guard++) {
    const eff = effectiveSeed(seed, state);
    const scenario = runtimeScenario(state);
    const reach = reachable(eff, scenario, progressOf(state));

    // A closed Lock whose outside is reachable but no Route can open.
    const blockedLock = eff.locks.find((l) => {
      const region = eff.regions.find((r) => r.id === l.regionId)!;
      return !reach.openRegions.has(l.regionId) && region.parentId !== null && reach.openRegions.has(region.parentId);
    });
    // The earliest Beat that is not reachable although its predecessor is.
    const blockedBeat = eff.beats
      .filter((b) => !reach.beats.has(b.id))
      .sort((a, b) => a.index - b.index)
      .find((b) => b.index === 0 || reach.beats.has(eff.beats[b.index - 1]!.id));

    let extra: ExtraRoute | null = null;
    if (blockedBeat) {
      const previous = blockedBeat.index > 0 ? eff.beats[blockedBeat.index - 1]! : null;
      const home = blockedBeat.final
        ? eff.regions.find((r) => r.kind === 'deep')!
        : [...eff.regions]
            .filter((r) => r.kind !== 'deep' && reach.openRegions.has(r.id))
            .sort((a, b) => b.depth - a.depth)[0]!;
      // If the Beat's own Region is not open, the Lock is the real block.
      if (reach.openRegions.has(home.id)) {
        extra = {
          owner: { kind: 'beat', id: blockedBeat.id },
          reason: 'recovery',
          route: {
            id: `${blockedBeat.id}-recovery-${state.extraRoutes.length + 1}`,
            approach: 'fight',
            text: `${blockedBeat.title}: the way is harder now, and it will have to be forced`,
            regionId: home.id,
            requires: previous ? [{ kind: 'beat', id: previous.id }] : [],
            ...(blockedBeat.final ? { finale: 'fight' as const } : {}),
          },
        };
      }
    }
    if (!extra && blockedLock) {
      const region = eff.regions.find((r) => r.id === blockedLock.regionId)!;
      extra = {
        owner: { kind: 'lock', id: blockedLock.id },
        reason: 'recovery',
        route: {
          id: `${blockedLock.id}-recovery-${state.extraRoutes.length + 1}`,
          approach: 'fight',
          text: `Force ${blockedLock.name} by strength alone`,
          regionId: region.parentId!,
          requires: [],
        },
      };
    }
    if (!extra) break;
    state.extraRoutes.push(extra);
    added.push(extra);
  }
  return added;
}
