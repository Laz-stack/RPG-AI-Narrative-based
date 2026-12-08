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

/** Enemy health scales with the Region's tier (and the threat breaking adds a tier). */
export function enemyScale(tier: number): number {
  return 0.85 + 0.3 * tier;
}

export function enemyAttackScale(tier: number): number {
  return 0.9 + 0.15 * tier;
}

/** Boss scaling (Antagonist, Betrayal), kept separate so bosses stay short and dangerous. */
export const BOSS = {
  hpPerLevel: (level: number) => 1 + 0.06 * (level - 1),
  hpPerTier: (tier: number) => 1 + 0.05 * tier,
  attackPerLevel: (level: number) => 1 + 0.05 * (level - 1),
  attackPerTier: (tier: number) => 1 + 0.05 * tier,
  /** A lone hero faces a smaller boss than a full party does. */
  hpPerPartySize: (size: number) => 0.45 + 0.18 * size,
};

/** How many enemies a story or ambush Fight brings: roughly one per party member. */
export function enemyCountFor(partySize: number, extra: number): number {
  return Math.max(1, Math.min(3, partySize + extra));
}
