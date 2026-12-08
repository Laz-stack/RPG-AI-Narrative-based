/**
 * Seed codes: the short shareable code that fully determines a Run.
 *
 * Format: `<GENRE>-XXXX-XXXX`, using Crockford base32 (no I, L, O, U), so a
 * code is easy to read aloud and type on a phone. Input is normalised: case
 * is ignored, and I/L become 1 and O becomes 0.
 */
import type { Rng } from './rng.js';

export const GENRE_PREFIXES = {
  'dark-fantasy': 'DF',
  'sci-fi': 'SF',
  noir: 'NR',
} as const;

export type GenreId = keyof typeof GENRE_PREFIXES;

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const BODY_LENGTH = 8;

export interface ParsedSeedCode {
  genre: GenreId;
  /** Canonical form, e.g. `DF-7K2M-Q9XA`. */
  code: string;
}

export function parseSeedCode(input: string): ParsedSeedCode {
  const cleaned = input
    .trim()
    .toUpperCase()
    .replace(/[\s_]/g, '-')
    .replace(/-+/g, '-');
  const match = /^([A-Z]{2})-?([0-9A-Z-]+)$/.exec(cleaned);
  if (!match) throw new Error(`Not a seed code: "${input}"`);
  const [, prefix, rawBody] = match as unknown as [string, string, string];
  const genre = (Object.keys(GENRE_PREFIXES) as GenreId[]).find(
    (g) => GENRE_PREFIXES[g] === prefix,
  );
  if (!genre) throw new Error(`Unknown genre prefix "${prefix}" in "${input}"`);
  const body = rawBody.replace(/-/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  if (body.length !== BODY_LENGTH || [...body].some((ch) => !ALPHABET.includes(ch))) {
    throw new Error(`Seed code body must be ${BODY_LENGTH} base32 characters: "${input}"`);
  }
  return { genre, code: `${prefix}-${body.slice(0, 4)}-${body.slice(4)}` };
}

export function isSeedCode(input: string): boolean {
  try {
    parseSeedCode(input);
    return true;
  } catch {
    return false;
  }
}

/** A new random seed code for a genre. Pass an Rng to make it reproducible. */
export function randomSeedCode(genre: GenreId, rng?: Rng): string {
  const random = rng ? () => rng.next() : Math.random;
  let body = '';
  for (let i = 0; i < BODY_LENGTH; i++) {
    body += ALPHABET[Math.floor(random() * ALPHABET.length)];
  }
  return parseSeedCode(`${GENRE_PREFIXES[genre]}-${body}`).code;
}
