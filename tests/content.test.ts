import { describe, expect, it } from 'vitest';
import { loadGenrePack } from '../src/engine/content/loader.js';

describe('dark fantasy genre pack', () => {
  it('loads and passes schema and reference checks', () => {
    const pack = loadGenrePack('dark-fantasy');
    expect(pack.meta.displayNames.pressureClock).toBe('the Tide');
    expect(pack.classes.filter((c) => c.playable)).toHaveLength(5);
  });

  it('every objective has at least one compatible truth and antagonist', () => {
    const pack = loadGenrePack('dark-fantasy');
    for (const o of pack.objectives) {
      const truths = pack.truths.filter((t) => t.objectives.includes(o.id));
      expect(truths.length, o.id).toBeGreaterThan(0);
      for (const t of truths) {
        expect(pack.antagonists.some((a) => a.truths.includes(t.id)), t.id).toBe(true);
      }
    }
  });
});
