/**
 * Where things stand in a Region's stilt village. Pure and deterministic: the
 * same Region and the same set of things always give the same village, so a
 * resumed Run looks the way it did. No three.js here; the scene draws this.
 *
 * Coordinates: x runs east, z runs south (the camera looks north, toward -z).
 * The deck of every walkway is at y = 0.
 */
import { Rng } from '../../../src/engine/rng.js';

export type SpotKind = 'story' | 'enemy' | 'person' | 'lock' | 'chest' | 'road' | 'rest';
export type Glass = 'amber' | 'cobalt' | 'ruby' | 'violet' | 'sea' | 'clear';

/** One thing in the village the player can walk up to, with what they can do there. */
export interface SpotInput<T> {
  id: string;
  kind: SpotKind;
  /** Short name for the compass: a first name, "Story", a Region. */
  name: string;
  choices: T[];
}

export interface Spot<T> extends SpotInput<T> {
  x: number;
  z: number;
  /** The walkway the spot stands on, for walking there. */
  walk: number;
}

export interface Walk {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface House {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** Which side its door faces: toward +x or -x. */
  facing: 1 | -1;
}

export interface Village<T> {
  walks: Walk[];
  houses: House[];
  spots: Spot<T>[];
}

/** The main boardwalk runs north; two cross walks branch off it. */
export const WALKS: Walk[] = [
  { x0: -2, x1: 2, z0: -46, z1: 9 },
  { x0: -17, x1: 17, z0: -13.5, z1: -10.5 },
  { x0: -15, x1: 15, z0: -31.5, z1: -28.5 },
];

const CROSS_Z = [-12, -30];

type Slot = { x: number; z: number; walk: number };

/** Candidate places per kind, in no order; the Region's seed shuffles them. */
const SLOTS: Record<SpotKind, Slot[]> = {
  road: [
    { x: 0, z: -44.5, walk: 0 },
    { x: -15.5, z: -12, walk: 1 },
    { x: 15.5, z: -12, walk: 1 },
    { x: -13.5, z: -30, walk: 2 },
    { x: 13.5, z: -30, walk: 2 },
    { x: 0, z: 7.5, walk: 0 },
  ],
  story: [
    { x: -1.1, z: -21, walk: 0 },
    { x: 1.1, z: -37, walk: 0 },
    { x: 9, z: -29.4, walk: 2 },
    { x: -1.1, z: -5, walk: 0 },
  ],
  lock: [
    { x: 1.1, z: -21, walk: 0 },
    { x: -9, z: -29.4, walk: 2 },
    { x: -1.1, z: -37, walk: 0 },
  ],
  person: [
    { x: 1, z: -16, walk: 0 },
    { x: 7.5, z: -12.4, walk: 1 },
    { x: -1, z: -25, walk: 0 },
    { x: -6.5, z: -11.6, walk: 1 },
    { x: 5, z: -30.4, walk: 2 },
    { x: 1, z: -2, walk: 0 },
    { x: -1, z: -41, walk: 0 },
  ],
  enemy: [{ x: 0, z: -18, walk: 0 }],
  chest: [
    { x: -11, z: -11.2, walk: 1 },
    { x: 11, z: -29.2, walk: 2 },
    { x: 1.3, z: -43, walk: 0 },
    { x: 11.5, z: -12.8, walk: 1 },
  ],
  rest: [{ x: 1.3, z: 4, walk: 0 }],
};

/** Stilt houses along the walks; doors face the walk. */
const HOUSES: House[] = [
  { x: -5.5, z: -21, w: 5, d: 6, h: 4.2, facing: 1 },
  { x: 5.5, z: -37, w: 5, d: 6, h: 4.6, facing: -1 },
  { x: 5.5, z: -21, w: 5, d: 5, h: 3.6, facing: -1 },
  { x: -5.5, z: -37, w: 5, d: 5, h: 3.4, facing: 1 },
  { x: -5.5, z: -5, w: 5, d: 6, h: 3.8, facing: 1 },
  { x: 5.5, z: -4, w: 4.5, d: 5, h: 3.2, facing: -1 },
  { x: 12, z: -34.5, w: 5, d: 4, h: 3.4, facing: -1 },
  { x: -12, z: -34.5, w: 5, d: 4, h: 3.2, facing: 1 },
  { x: -11, z: -7.5, w: 4, d: 4, h: 3, facing: 1 },
  { x: 12, z: -16.5, w: 4.5, d: 4, h: 3.4, facing: -1 },
];

/**
 * Lays out a Region's things. Each thing hashes to its own slot, so taking
 * one thing away leaves the rest where they stood. More things of one kind
 * than slots stand together on the last slot tried.
 */
export function layoutVillage<T>(regionId: string, things: SpotInput<T>[]): Village<T> {
  const taken = new Set<Slot>();
  const spots: Spot<T>[] = [];
  const ordered = [...things].sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
  for (const t of ordered) {
    const pool = SLOTS[t.kind];
    const start = new Rng(`roam/${regionId}/${t.id}`).int(0, pool.length - 1);
    let slot = pool[start]!;
    for (let i = 0; i < pool.length; i++) {
      const s = pool[(start + i) % pool.length]!;
      if (!taken.has(s)) {
        slot = s;
        break;
      }
    }
    taken.add(slot);
    spots.push({ ...t, x: slot.x, z: slot.z, walk: slot.walk });
  }
  // Keep the caller's order: it is the order of importance.
  spots.sort((p, q) => things.findIndex((t) => t.id === p.id) - things.findIndex((t) => t.id === q.id));
  return { walks: WALKS, houses: HOUSES, spots };
}

/** Is a point on a walkway, keeping `margin` from the edges? */
export function onWalk(x: number, z: number, margin = 0.45): boolean {
  return WALKS.some((w) => x >= w.x0 + margin && x <= w.x1 - margin && z >= w.z0 + margin && z <= w.z1 - margin);
}

/** Which walk a point is on: a cross walk wins where they meet. */
export function walkAt(x: number, z: number): number {
  for (let i = WALKS.length - 1; i >= 0; i--) {
    const w = WALKS[i]!;
    if (x >= w.x0 && x <= w.x1 && z >= w.z0 && z <= w.z1) return i;
  }
  return 0;
}

/**
 * Waypoints from a point to a spot, along the walks: out to the main
 * boardwalk, along it, then out along the spot's walk.
 */
export function pathTo(from: { x: number; z: number }, to: { x: number; z: number; walk: number }): { x: number; z: number }[] {
  const here = walkAt(from.x, from.z);
  const pts: { x: number; z: number }[] = [];
  if (here !== 0 && here !== to.walk) pts.push({ x: 0, z: CROSS_Z[here - 1]! });
  if (to.walk !== 0 && here !== to.walk) pts.push({ x: 0, z: CROSS_Z[to.walk - 1]! });
  pts.push({ x: to.x, z: to.z });
  return pts;
}

export type Bearing = 'here' | 'ahead' | 'left' | 'right' | 'behind';

/** Where a spot lies from the player, as the fixed camera sees it. */
export function bearing(from: { x: number; z: number }, to: { x: number; z: number }, near = 2.6): Bearing {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.hypot(dx, dz) <= near) return 'here';
  const a = Math.atan2(dx, -dz); // 0 = north (up the screen), positive = east
  if (Math.abs(a) <= Math.PI / 4) return 'ahead';
  if (Math.abs(a) >= (3 * Math.PI) / 4) return 'behind';
  return a > 0 ? 'right' : 'left';
}

/** Moves a point by (dx, dz), sliding along walk edges instead of stopping dead. */
export function slide(x: number, z: number, dx: number, dz: number): { x: number; z: number } {
  if (onWalk(x + dx, z + dz)) return { x: x + dx, z: z + dz };
  if (onWalk(x + dx, z)) return { x: x + dx, z };
  if (onWalk(x, z + dz)) return { x, z: z + dz };
  return { x, z };
}

/** Is it night at this point of the Run's clock? The last third of each day. */
export function isNight(minutes: number, minutesPerDay: number): boolean {
  const part = (minutes % minutesPerDay) / minutesPerDay;
  return part >= 2 / 3;
}
