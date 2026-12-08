/**
 * Character strength. There is no experience or grinding: strength comes from
 * story progress. Each completed Beat raises the party's level by one.
 */
import type { ClassDef } from '../content/schema.js';

export interface ScaledStats {
  maxHp: number;
  maxResource: number;
  attack: number;
  defense: number;
  speed: number;
}

export function levelFromBeats(beatsDone: number): number {
  return 1 + beatsDone;
}

export function scaledClassStats(cls: ClassDef, level: number): ScaledStats {
  const step = level - 1;
  return {
    maxHp: Math.round(cls.stats.hp * (1 + 0.12 * step)),
    maxResource: cls.stats.resource,
    attack: Math.round(cls.stats.attack * (1 + 0.08 * step)),
    defense: Math.round(cls.stats.defense * (1 + 0.06 * step)),
    speed: cls.stats.speed,
  };
}

/** Enemies scale with the Region's tier, and with the threat breaking. */
export function enemyScale(tier: number): number {
  return 1 + 0.22 * tier;
}
