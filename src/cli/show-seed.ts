/**
 * Prints the Run Seed for a Seed code (full spoilers).
 *   npm run seed -- DF-7K2M-Q9XA        (readable summary)
 *   npm run seed -- DF-7K2M-Q9XA --json (full Run Seed)
 *   npm run seed                        (a random code)
 */
import { loadGenrePack } from '../engine/content/loader.js';
import { createRunSeed } from '../engine/seed/create.js';
import { describeRunSeed } from '../engine/seed/describe.js';
import { randomSeedCode } from '../engine/seedCode.js';

const args = process.argv.slice(2);
const json = args.includes('--json');
const code = args.find((a) => !a.startsWith('--')) ?? randomSeedCode('dark-fantasy');
const pack = loadGenrePack('dark-fantasy');
const { seed, report, attempts } = createRunSeed(code, pack);
if (json) {
  console.log(JSON.stringify(seed, null, 2));
} else {
  console.log(describeRunSeed(seed, pack));
  const s = report.solvability;
  console.log(`\nValid: ${report.ok}${s ? `  pacifist route: ${s.pacifist}` : ''}  attempts: ${attempts.length}`);
  for (const [i, a] of attempts.entries()) {
    if (!a.ok) console.log(`  attempt ${i} rejected: ${a.errors.slice(0, 3).join('; ')}`);
  }
}
