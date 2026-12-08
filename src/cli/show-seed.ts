/**
 * Prints the Run Seed for a Seed code.
 *   npm run seed -- DF-7K2M-Q9XA        (readable summary, full spoilers)
 *   npm run seed -- DF-7K2M-Q9XA --json (full Run Seed)
 *   npm run seed                        (a random code)
 */
import { loadGenrePack } from '../engine/content/loader.js';
import { describeRunSeed } from '../engine/seed/describe.js';
import { generateRunSeed } from '../engine/seed/generate.js';
import { randomSeedCode } from '../engine/seedCode.js';

const args = process.argv.slice(2);
const json = args.includes('--json');
const code = args.find((a) => !a.startsWith('--')) ?? randomSeedCode('dark-fantasy');
const pack = loadGenrePack('dark-fantasy');
const seed = generateRunSeed(code, pack);
console.log(json ? JSON.stringify(seed, null, 2) : describeRunSeed(seed, pack));
