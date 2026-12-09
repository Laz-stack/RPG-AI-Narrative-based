import { describe, expect, it } from 'vitest';
import { bearing, isNight, layoutVillage, onWalk, pathTo, slide, WALKS, type SpotInput } from '../web/src/roam/layout.js';

const things: SpotInput<string>[] = [
  { id: 'route-a', kind: 'story', name: 'Story', choices: ['a'] },
  { id: 'route-b', kind: 'story', name: 'Story', choices: ['b'] },
  { id: 'npc-1', kind: 'person', name: 'Dagny', choices: ['talk'] },
  { id: 'npc-2', kind: 'person', name: 'Rowan', choices: ['talk'] },
  { id: 'chest-1', kind: 'chest', name: 'Hidden', choices: ['open'] },
  { id: 'road-x', kind: 'road', name: 'Breach', choices: ['go'] },
  { id: 'road-y', kind: 'road', name: 'Pier', choices: ['go'] },
  { id: 'rest', kind: 'rest', name: 'Rest', choices: ['rest'] },
];

describe('roam village layout', () => {
  it('is the same village for the same Region', () => {
    expect(layoutVillage('saltmere', things)).toEqual(layoutVillage('saltmere', things));
  });

  it('puts every thing on a walkway, each on its own spot', () => {
    const v = layoutVillage('saltmere', things);
    const seen = new Set<string>();
    for (const s of v.spots) {
      expect(onWalk(s.x, s.z, 0)).toBe(true);
      seen.add(`${s.x},${s.z}`);
    }
    expect(seen.size).toBe(things.length);
  });

  it('keeps things where they stood when another is taken away', () => {
    const before = layoutVillage('saltmere', things);
    const after = layoutVillage('saltmere', things.filter((t) => t.id !== 'chest-1'));
    for (const s of after.spots) {
      const was = before.spots.find((b) => b.id === s.id)!;
      expect([s.x, s.z]).toEqual([was.x, was.z]);
    }
  });

  it('keeps the order it was given', () => {
    expect(layoutVillage('r', things).spots.map((s) => s.id)).toEqual(things.map((t) => t.id));
  });

  it('walks out along the cross walks through the main boardwalk', () => {
    const route = pathTo({ x: 12, z: -12 }, { x: -10, z: -30, walk: 2 });
    expect(route).toEqual([{ x: 0, z: -12 }, { x: 0, z: -30 }, { x: -10, z: -30 }]);
    for (let i = 1; i < route.length; i++) {
      // Each leg stays on the deck: check its midpoint.
      const a = i === 0 ? { x: 12, z: -12 } : route[i - 1]!;
      const b = route[i]!;
      expect(onWalk((a.x + b.x) / 2, (a.z + b.z) / 2, 0)).toBe(true);
    }
  });

  it('slides along an edge instead of stepping into the water', () => {
    const edge = WALKS[0]!.x1 - 0.5;
    const moved = slide(edge, 0, 1, -1);
    expect(moved.x).toBe(edge);
    expect(moved.z).toBe(-1);
  });

  it('names where a thing lies as the camera sees it', () => {
    expect(bearing({ x: 0, z: 0 }, { x: 0, z: -10 })).toBe('ahead');
    expect(bearing({ x: 0, z: 0 }, { x: 0, z: 10 })).toBe('behind');
    expect(bearing({ x: 0, z: 0 }, { x: 10, z: 0 })).toBe('right');
    expect(bearing({ x: 0, z: 0 }, { x: -10, z: 0 })).toBe('left');
    expect(bearing({ x: 0, z: 0 }, { x: 1, z: 1 })).toBe('here');
  });

  it('makes the last third of each day night', () => {
    expect(isNight(0, 6)).toBe(false);
    expect(isNight(3.9, 6)).toBe(false);
    expect(isNight(4, 6)).toBe(true);
    expect(isNight(6.5, 6)).toBe(false);
  });
});
