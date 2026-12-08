/** Fight and finale resolvers used by simulations. Replaced by the real combat engine in M4 and Endings in M5. */
import type { EngineContext } from '../engine/world/actions.js';
import type { WorldState } from '../engine/world/state.js';
import type { BotStyle } from './bot.js';
import { stubFightResolver, type FightResolver } from './runner.js';

export const combatFightResolver: FightResolver = stubFightResolver;

export function settleFinaleForBot(_style: BotStyle) {
  return (_ctx: EngineContext, state: WorldState): WorldState => state;
}
