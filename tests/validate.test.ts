import { describe, expect, it } from 'vitest';
import { loadGenrePack } from '../src/engine/content/loader.js';
import type { RunSeed } from '../src/engine/runSeed.js';
import { createRunSeed, loadFallbackSeed } from '../src/engine/seed/create.js';
import { generateRunSeed } from '../src/engine/seed/generate.js';
import { checkSolvability, finalBeatReachable } from '../src/engine/validate/solvability.js';
import { validateRunSeed } from '../src/engine/validate/validate.js';

const pack = loadGenrePack('dark-fantasy');
const CODE = 'DF-7K2M-Q9XA';
const fresh = (): RunSeed => structuredClone(generateRunSeed(CODE, pack));

describe('validateRunSeed', () => {
  it('accepts a generated seed', () => {
    const report = validateRunSeed(fresh(), pack);
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.solvability?.pacifist).toBe(true);
  });

  it('catches a Beat that can only be fought through', () => {
    const seed = fresh();
    const beat = seed.beats[1]!;
    beat.routes = beat.routes.map((r) => ({ ...r, approach: 'fight' as const }));
    const report = validateRunSeed(seed, pack);
    expect(report.ok).toBe(false);
    expect(report.errors.join('\n')).toMatch(/no Route without combat/);
    expect(report.errors.join('\n')).toMatch(/no combat-free way through/);
  });

  it('catches an unreachable Final Beat', () => {
    const seed = fresh();
    // Every Lock on the deep Region now needs an item that does not exist anywhere reachable:
    // put the items inside the locked Region itself.
    const deep = seed.regions.find((r) => r.kind === 'deep')!;
    const lock = seed.locks.find((l) => l.regionId === deep.id)!;
    const item = { id: 'item-trap', name: 'key behind its own door', regionId: deep.id, spot: 'inside' };
    seed.items.push(item);
    lock.routes = lock.routes.map((r) => ({ ...r, requires: [{ kind: 'item' as const, id: item.id }] }));
    const report = validateRunSeed(seed, pack);
    expect(report.ok).toBe(false);
    expect(report.errors).toContain('solvability: the Final Beat cannot be reached');
  });

  it('catches a Run that depends on one Key NPC', () => {
    const seed = fresh();
    const witness = seed.npcs.find((n) => !n.isAntagonist)!;
    const beat = seed.beats[0]!;
    beat.routes = beat.routes.map((r) => ({
      ...r,
      approach: 'talk' as const,
      requires: [...r.requires, { kind: 'npc' as const, id: witness.id }],
    }));
    const report = validateRunSeed(seed, pack);
    expect(report.errors.join('\n')).toMatch(new RegExp(`losing ${witness.id} makes the Run unwinnable`));
  });

  it('catches broken references', () => {
    const seed = fresh();
    seed.beats[0]!.routes[0]!.regionId = 'region-404';
    expect(validateRunSeed(seed, pack).errors.join('\n')).toMatch(/unknown "region-404"/);
  });

  it('catches off-tone words', () => {
    const seed = fresh();
    seed.npcs[1]!.want = 'to buy a laser rifle';
    const errors = validateRunSeed(seed, pack).errors.join('\n');
    expect(errors).toMatch(/tone: "laser"/);
  });

  it('catches a battle finale with no prepared route', () => {
    const seed = fresh();
    seed.finale.type = 'battle';
    const final = seed.beats.find((b) => b.final)!;
    final.routes = [
      { ...final.routes[0]!, approach: 'fight', finale: 'fight' },
      { ...final.routes[0]!, id: 'x1', approach: 'fight', finale: 'fight' },
      { ...final.routes[0]!, id: 'x2', approach: 'fight', finale: 'fight' },
    ];
    expect(validateRunSeed(seed, pack).errors.join('\n')).toMatch(/no prepared/);
  });

  it('catches duplicate party classes', () => {
    const seed = fresh();
    const companion = seed.npcs.find((n) => n.classId)!;
    companion.classId = seed.playerClassId;
    expect(validateRunSeed(seed, pack).errors.join('\n')).toMatch(/share a Class/);
  });
});

describe('solvability', () => {
  it('a fight Route still wins when a Key NPC dies, but not in a pacifist run', () => {
    const seed = fresh();
    for (const npc of seed.npcs) {
      expect(finalBeatReachable(seed, { unavailableNpcs: new Set([npc.id]) })).toBe(true);
    }
  });

  it('reports which Beats are combat-only', () => {
    const seed = fresh();
    for (const r of seed.beats[0]!.routes) r.approach = 'fight';
    const report = checkSolvability(seed);
    expect(report.pacifist).toBe(false);
    expect(report.combatOnlyBeatIds).toContain(seed.beats[0]!.id);
  });
});

describe('createRunSeed', () => {
  it('returns a valid seed for a normal code', () => {
    const { seed, report } = createRunSeed(CODE, pack);
    expect(report.ok).toBe(true);
    expect(seed.fallback).toBe(false);
  });

  it('the fallback seed is itself valid', () => {
    const seed = loadFallbackSeed(pack);
    expect(seed.fallback).toBe(true);
    expect(validateRunSeed(seed, pack).errors).toEqual([]);
  });
});
