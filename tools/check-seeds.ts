/**
 * Batch check: generate many Seed codes, validate every Run Seed, and report
 * failures and variety. Used to find table combinations that break.
 *
 *   npm run check-seeds            (1,000 seeds)
 *   npm run check-seeds -- 5000    (any count)
 *   npm run check-seeds -- 1000 --raw   (first attempt only, no retries)
 */
import { loadGenrePack } from '../src/engine/content/loader.js';
import { Rng } from '../src/engine/rng.js';
import { generateRunSeed } from '../src/engine/seed/generate.js';
import { createRunSeed } from '../src/engine/seed/create.js';
import { randomSeedCode } from '../src/engine/seedCode.js';
import { validateRunSeed } from '../src/engine/validate/validate.js';

const args = process.argv.slice(2);
const count = Number(args.find((a) => /^\d+$/.test(a)) ?? 1000);
const raw = args.includes('--raw');
const pack = loadGenrePack('dark-fantasy');
const rng = new Rng('check-seeds');

const started = performance.now();
let firstTry = 0;
let retried = 0;
let fallback = 0;
const errorKinds = new Map<string, number>();
const variety = {
  objective: new Map<string, number>(),
  finaleType: new Map<string, number>(),
  truth: new Map<string, number>(),
  antagonist: new Map<string, number>(),
  twist: new Map<string, number>(),
  regions: new Map<string, number>(),
};
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const failingCodes: string[] = [];

for (let i = 0; i < count; i++) {
  const code = randomSeedCode('dark-fantasy', rng);
  if (raw) {
    const seed = generateRunSeed(code, pack);
    const report = validateRunSeed(seed, pack);
    if (report.ok) firstTry++;
    else {
      failingCodes.push(code);
      for (const e of report.errors) bump(errorKinds, e.replace(/(npc|beat|lock|region|item)-\d+/g, '$1-N'));
    }
    continue;
  }
  const { seed, report, attempts } = createRunSeed(code, pack);
  if (seed.fallback) {
    fallback++;
    failingCodes.push(code);
  } else if (seed.attempt === 0) firstTry++;
  else retried++;
  for (const r of attempts) {
    for (const e of r.errors) bump(errorKinds, e.replace(/(npc|beat|lock|region|item)-\d+/g, '$1-N'));
  }
  if (!report.ok && !seed.fallback) failingCodes.push(code);
  bump(variety.objective, seed.finale.objective);
  bump(variety.finaleType, seed.finale.type);
  bump(variety.truth, seed.truth.templateId);
  bump(variety.antagonist, seed.antagonist.templateId);
  bump(variety.twist, seed.twist.templateId);
  bump(variety.regions, String(seed.regions.length));
}

const ms = performance.now() - started;
const pct = (n: number) => `${((100 * n) / count).toFixed(1)}%`;
console.log(`Checked ${count} seeds in ${(ms / 1000).toFixed(2)}s (${raw ? 'first attempt only' : 'with retries'})`);
console.log(`  valid on first try: ${firstTry} (${pct(firstTry)})`);
if (!raw) {
  console.log(`  valid after retry:  ${retried} (${pct(retried)})`);
  console.log(`  fell back:          ${fallback} (${pct(fallback)})`);
}
if (errorKinds.size) {
  console.log('\nRejected-attempt reasons:');
  for (const [k, v] of [...errorKinds].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${v}x ${k}`);
}
if (!raw) {
  console.log('\nVariety:');
  for (const [name, m] of Object.entries(variety)) {
    console.log(`  ${name}: ${[...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
}
if (failingCodes.length) console.log(`\nExample failing codes: ${failingCodes.slice(0, 5).join(', ')}`);
process.exitCode = (raw ? failingCodes.length > count : fallback > 0) ? 1 : 0;
