/**
 * The safe way to get a Run Seed: generate, validate, retry, and fall back to
 * the Genre pack's hand-checked seed so a Run always starts.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT_ROOT, type GenrePack } from '../content/loader.js';
import { RunSeedSchema, type RunSeed } from '../runSeed.js';
import { validateRunSeed, type ValidationReport } from '../validate/validate.js';
import { generateRunSeed } from './generate.js';

export const MAX_ATTEMPTS = 5;

export interface CreatedRunSeed {
  seed: RunSeed;
  /** Report for the returned seed. */
  report: ValidationReport;
  /** Reports for every attempt, including rejected ones. */
  attempts: ValidationReport[];
}

export function createRunSeed(seedCode: string, pack: GenrePack): CreatedRunSeed {
  const attempts: ValidationReport[] = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let seed: RunSeed;
    try {
      seed = generateRunSeed(seedCode, pack, attempt);
    } catch (err) {
      if (attempt === 0 && /not a seed code|genre/i.test((err as Error).message)) throw err;
      attempts.push({ ok: false, errors: [`generation: ${(err as Error).message}`], solvability: null });
      continue;
    }
    const report = validateRunSeed(seed, pack);
    attempts.push(report);
    if (report.ok) return { seed, report, attempts };
  }
  const seed = loadFallbackSeed(pack);
  return { seed, report: validateRunSeed(seed, pack), attempts };
}

export function loadFallbackSeed(pack: GenrePack, root = CONTENT_ROOT): RunSeed {
  const path = join(root, pack.meta.genre, 'fallback-seed.json');
  if (!existsSync(path)) throw new Error(`No fallback seed for ${pack.meta.genre} at ${path}`);
  const seed = RunSeedSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  return { ...seed, fallback: true };
}
