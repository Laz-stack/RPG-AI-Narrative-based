/** Fight and finale resolvers used by simulations. */
import { runBattle, startBattle } from '../engine/combat/battle.js';
import { battleToFightResult, botPartyPolicy, simulatedDefense } from '../engine/combat/policies.js';
import type { EngineContext } from '../engine/world/actions.js';
import type { WorldState } from '../engine/world/state.js';
import type { BotStyle } from './bot.js';
import type { FightResolver } from './runner.js';

/** How good the simulated player is at dodging and parrying (0 to 1). */
export let simulatedDefenseSkill = 0.55;
export function setSimulatedDefenseSkill(v: number): void {
  simulatedDefenseSkill = v;
}

export const combatFightResolver: FightResolver = (ctx, state, fight) => {
  const battle = startBattle(ctx.seed, ctx.pack, state, fight);
  runBattle(battle, ctx.pack, botPartyPolicy, simulatedDefense(simulatedDefenseSkill, { key: battle.rngKey }));
  return battleToFightResult(battle);
};

export function settleFinaleForBot(_style: BotStyle) {
  return (_ctx: EngineContext, state: WorldState): WorldState => state;
}
