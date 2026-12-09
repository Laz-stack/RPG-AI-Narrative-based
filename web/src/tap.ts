/**
 * One timed tap: a light travels toward a mark; the player taps as it
 * arrives. Used for dodging and parrying, for the party's own strikes, and
 * for each step of a chase. The caller draws the light with `paint`.
 */
import { judgeTap, type TapResult } from '../../src/engine/combat/timing.js';

export interface TapSpec {
  /** Milliseconds for the light to reach the mark. */
  travel: number;
  /** Width of the whole tap window, centred on the mark. */
  window: number;
  /** Share of the half-window that counts as perfect. */
  perfectShare: number;
  /** Where the light pauses, as a share of the way (a feint), or null. */
  feint?: number | null;
  /** Pause before the light starts. */
  lead?: number;
  /** Draws the light at progress 0..1. */
  paint: (progress: number) => void;
}

export interface TapOutcome {
  result: TapResult;
  /** True if the tap came before the window, false if after, null if on time or no tap. */
  early: boolean | null;
  tapped: boolean;
}

export function timedTap(spec: TapSpec): Promise<TapOutcome> {
  const { travel, window, perfectShare, feint = null, lead = 250, paint } = spec;
  return new Promise((resolve) => {
    let start = 0;
    let tapAt: number | null = null;
    let done = false;
    const progress = (t: number) => {
      if (feint === null) return Math.min(1, t / travel);
      const a = travel * 0.4;
      const hold = travel * 0.27;
      if (t < a) return (t / a) * feint;
      if (t < a + hold) return feint;
      return Math.min(1, feint + ((t - a - hold) / (travel - a - hold)) * (1 - feint));
    };
    const finish = () => {
      if (done) return;
      done = true;
      document.removeEventListener('pointerdown', onTap);
      const offset = tapAt === null ? null : tapAt - (start + travel);
      const result = judgeTap(offset, window, perfectShare);
      paint(1);
      resolve({ result, early: result === 'miss' && offset !== null ? offset < 0 : null, tapped: tapAt !== null });
    };
    const onTap = (e: Event) => {
      if (done || !(e.target as HTMLElement).closest('[data-tap]')) return;
      e.preventDefault();
      if (tapAt === null && start) {
        tapAt = performance.now();
        finish();
      }
    };
    document.addEventListener('pointerdown', onTap);
    const frame = (now: number) => {
      if (done) return;
      if (!start) start = now;
      const t = now - start;
      paint(progress(t));
      if (t > travel + window / 2) return finish();
      requestAnimationFrame(frame);
    };
    setTimeout(() => requestAnimationFrame(frame), lead);
  });
}

export function buzz(result: TapResult): void {
  if (navigator.vibrate) navigator.vibrate(result === 'miss' ? [40, 30, 60] : result === 'perfect' ? 25 : 10);
}
