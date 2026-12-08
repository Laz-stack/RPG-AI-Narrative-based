import { describe, expect, it } from 'vitest';
import { loadGenrePack } from '../src/engine/content/loader.js';
import { RunSeedSchema } from '../src/engine/runSeed.js';
import { generateRunSeed } from '../src/engine/seed/generate.js';
import { Rng } from '../src/engine/rng.js';
import { randomSeedCode } from '../src/engine/seedCode.js';

const pack = loadGenrePack('dark-fantasy');

describe('generateRunSeed', () => {
  it('gives an identical Run Seed for the same code', () => {
    const a = generateRunSeed('DF-7K2M-Q9XA', pack);
    const b = generateRunSeed('df 7k2m q9xa', pack);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('gives different Run Seeds for different codes', () => {
    const rng = new Rng('variety');
    const seeds = Array.from({ length: 30 }, () => generateRunSeed(randomSeedCode('dark-fantasy', rng), pack));
    const signatures = new Set(
      seeds.map((s) => [s.finale.objective, s.truth.templateId, s.antagonist.templateId, s.twist.templateId].join('|')),
    );
    expect(signatures.size).toBeGreaterThan(20);
    const objectives = new Set(seeds.map((s) => s.finale.objective));
    expect(objectives.size).toBeGreaterThanOrEqual(4);
  });

  it('produces a schema-valid Run Seed', () => {
    const rng = new Rng('schema');
    for (let i = 0; i < 50; i++) {
      const seed = generateRunSeed(randomSeedCode('dark-fantasy', rng), pack);
      const parsed = RunSeedSchema.safeParse(seed);
      expect(parsed.success, parsed.success ? '' : parsed.error.message).toBe(true);
    }
  });

  it('a regeneration attempt changes the result but stays reproducible', () => {
    const a1 = generateRunSeed('DF-7K2M-Q9XA', pack, 1);
    const a1again = generateRunSeed('DF-7K2M-Q9XA', pack, 1);
    const a0 = generateRunSeed('DF-7K2M-Q9XA', pack, 0);
    expect(JSON.stringify(a1)).toBe(JSON.stringify(a1again));
    expect(JSON.stringify(a1)).not.toBe(JSON.stringify(a0));
  });

  it('rejects a code for another genre', () => {
    expect(() => generateRunSeed('SF-AAAA-BBBB', pack)).toThrow(/sci-fi/);
  });
});
