import { describe, expect, it } from 'vitest';
import { Rng } from '../src/engine/rng.js';
import { isSeedCode, parseSeedCode, randomSeedCode } from '../src/engine/seedCode.js';

describe('Rng', () => {
  it('is deterministic for the same key', () => {
    const a = new Rng('DF-AAAA-BBBB');
    const b = new Rng('DF-AAAA-BBBB');
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('differs for different keys', () => {
    const a = new Rng('DF-AAAA-BBBB');
    const b = new Rng('DF-AAAA-BBBC');
    expect(a.next()).not.toEqual(b.next());
  });

  it('keeps forks independent of calls on the parent', () => {
    const root1 = new Rng('k');
    const root2 = new Rng('k');
    root2.next();
    root2.next();
    expect(root1.fork('npcs').next()).toEqual(root2.fork('npcs').next());
  });

  it('int stays in range and hits both ends', () => {
    const rng = new Rng('range');
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = rng.int(1, 4);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(4);
      seen.add(v);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4]);
  });

  it('sample returns distinct items', () => {
    const rng = new Rng('sample');
    const out = rng.sample([1, 2, 3, 4, 5, 6], 4);
    expect(new Set(out).size).toBe(4);
  });

  it('weighted never picks zero-weight items', () => {
    const rng = new Rng('w');
    for (let i = 0; i < 500; i++) {
      expect(rng.weighted(['a', 'b', 'c'], (x) => (x === 'b' ? 0 : 1))).not.toBe('b');
    }
  });
});

describe('seed codes', () => {
  it('normalises case, spacing and look-alike letters', () => {
    expect(parseSeedCode('df 7k2m q9xa').code).toBe('DF-7K2M-Q9XA');
    expect(parseSeedCode('DF-OOLI-1234').code).toBe('DF-0011-1234');
  });

  it('reads the genre from the prefix', () => {
    expect(parseSeedCode('SF-AAAA-BBBB').genre).toBe('sci-fi');
  });

  it('rejects bad codes', () => {
    expect(isSeedCode('XX-AAAA-BBBB')).toBe(false);
    expect(isSeedCode('DF-AAAA-BBB')).toBe(false);
    expect(isSeedCode('DF-AAAA-BBBU')).toBe(false);
  });

  it('random codes are valid and reproducible with an Rng', () => {
    const a = randomSeedCode('dark-fantasy', new Rng('x'));
    const b = randomSeedCode('dark-fantasy', new Rng('x'));
    expect(a).toBe(b);
    expect(isSeedCode(a)).toBe(true);
    expect(a.startsWith('DF-')).toBe(true);
  });
});
