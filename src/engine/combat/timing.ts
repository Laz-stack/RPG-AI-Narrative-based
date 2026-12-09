/**
 * Timing difficulty for every tap the player makes: dodging and parrying
 * enemy strikes, landing their own attacks, and keeping their feet in a chase.
 *
 * Difficulty grows with the story (each completed Beat), the Region's depth,
 * bosses, and quick enemies. As it grows, the tap window narrows, the
 * perfect zone inside it narrows faster, and the light travels quicker.
 */

export interface Timing {
  /** 0 (first steps on the coast) to MAX_DIFFICULTY (the last boss). */
  difficulty: number;
  /** Multiplies an Attack pattern's window. */
  windowScale: number;
  /** Share of the half-window, either side of the mark, that counts as perfect (a parry or a critical hit). */
  perfectShare: number;
  /** Multiplies how long the light takes to reach the mark. */
  travelScale: number;
}

export type TapResult = 'perfect' | 'good' | 'miss';

export const MAX_DIFFICULTY = 0.8;

export interface TimingInput {
  beatsDone: number;
  tier: number;
  boss?: boolean;
  /** The foe's speed stat; ordinary enemies sit around 7 to 11. */
  speed?: number;
}

export function timingFor({ beatsDone, tier, boss = false, speed = 9 }: TimingInput): Timing {
  const quick = Math.max(-0.04, Math.min(0.06, (speed - 9) * 0.02));
  const raw = 0.07 * beatsDone + 0.05 * tier + (boss ? 0.15 : 0) + quick;
  const difficulty = round(Math.max(0, Math.min(MAX_DIFFICULTY, raw)));
  return {
    difficulty,
    windowScale: round(1 - 0.45 * difficulty),
    perfectShare: round((1 / 3) * (1 - 0.5 * difficulty)),
    travelScale: round(1 - 0.3 * difficulty),
  };
}

/** The window for the player's own attacks, before scaling. */
export const ATTACK_WINDOW_MS = 280;
/** Damage multiplier for a perfect attack. */
export const CRIT_MULTIPLIER = 1.5;

/**
 * Judges a tap. `offset` is the tap time minus the moment the light reaches
 * the mark (negative = early); null means no tap at all.
 */
export function judgeTap(offset: number | null, windowMs: number, perfectShare: number): TapResult {
  if (offset === null) return 'miss';
  const half = windowMs / 2;
  if (Math.abs(offset) <= half * perfectShare) return 'perfect';
  if (Math.abs(offset) <= half) return 'good';
  return 'miss';
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
