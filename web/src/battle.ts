/**
 * Interactive Fights: the engine's battle, with the player choosing skills
 * and tapping in time to dodge or parry.
 *
 * The engine asks for each strike's Defense result synchronously. To let the
 * player answer in real time, an enemy turn is previewed on a copy of the
 * battle (the engine is deterministic), the player answers each strike it
 * reveals, then the real turn runs with those answers.
 */
import {
  currentActor,
  enemyAct,
  partyAct,
  startBattle,
  type Battle,
  type DefenseRequest,
  type DefenseResult,
  type PartyChoice,
} from '../../src/engine/combat/battle.js';
import { battleToFightResult } from '../../src/engine/combat/policies.js';
import type { AttackPattern } from '../../src/engine/content/schema.js';
import type { EngineContext, FightResult } from '../../src/engine/world/actions.js';
import type { WorldState } from '../../src/engine/world/state.js';

export function beginBattle(ctx: EngineContext, state: WorldState): Battle {
  if (!state.pendingFight) throw new Error('No Fight is waiting');
  return startBattle(ctx.seed, ctx.pack, state, state.pendingFight);
}

export function isPartyTurn(b: Battle): boolean {
  return currentActor(b)?.side === 'party';
}

export function playerChoice(b: Battle, choice: PartyChoice): void {
  partyAct(b, choice);
}

/** Every strike the current enemy is about to make, given the answers so far. */
function preview(b: Battle, ctx: EngineContext, answers: DefenseResult[]): DefenseRequest[] {
  const copy = structuredClone(b);
  const requests: DefenseRequest[] = [];
  enemyAct(copy, ctx.pack, (req) => {
    requests.push(req);
    return answers[requests.length - 1] ?? 'hit';
  });
  return requests;
}

/**
 * Runs one enemy turn. `ask` is called once per strike aimed at the party,
 * in order, and resolves to the player's Defense result.
 */
export async function enemyTurn(b: Battle, ctx: EngineContext, ask: (req: DefenseRequest, index: number) => Promise<DefenseResult>): Promise<void> {
  const answers: DefenseResult[] = [];
  for (let guard = 0; guard < 20; guard++) {
    const requests = preview(b, ctx, answers);
    if (requests.length <= answers.length) break;
    answers.push(await ask(requests[answers.length]!, answers.length));
  }
  let i = 0;
  enemyAct(b, ctx.pack, () => answers[i++] ?? 'hit');
}

export function fightResult(b: Battle): FightResult {
  return battleToFightResult(b);
}

// ---------------------------------------------------------------------------
// Timing

/** How long the light takes to travel the rose window to the strike mark. */
export function travelMs(pattern: AttackPattern, strike: number): number {
  switch (pattern.id) {
    case 'delayed-strike':
      return 1700;
    case 'flurry':
      return strike === 0 ? 1100 : 620;
    case 'double-strike':
      return strike === 0 ? 1050 : 700;
    case 'projectile':
      return 1250;
    default:
      return 1150;
  }
}

/** Where a feint pauses the light, as a share of the way round (delayed strikes only). */
export function feintAt(pattern: AttackPattern): number | null {
  return pattern.id === 'delayed-strike' ? 0.55 : null;
}

export function windowMs(pattern: AttackPattern, assist: boolean): number {
  return Math.round(pattern.windowMs * (assist ? 1.6 : 1));
}

/**
 * Judges a tap. `offset` is the tap time minus the moment the light reaches
 * the mark (negative = early). The middle third of the window is a parry.
 */
export function judge(offset: number | null, window: number): DefenseResult {
  if (offset === null) return 'hit';
  const half = window / 2;
  if (Math.abs(offset) <= half / 3) return 'parried';
  if (Math.abs(offset) <= half) return 'dodged';
  return 'hit';
}
