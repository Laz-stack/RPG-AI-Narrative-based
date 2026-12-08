/** Fight and finale resolvers used by simulations. */
import { runBattle, startBattle } from '../engine/combat/battle.js';
import { battleToFightResult, botPartyPolicy, simulatedDefense } from '../engine/combat/policies.js';
import { finaleOptions, loadEndings } from '../engine/endings.js';
import { Rng } from '../engine/rng.js';
import { applyAction, type EngineContext } from '../engine/world/actions.js';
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

/** Which Endings each bot style reaches for first, in order. */
const ENDING_TASTE: Record<Exclude<BotStyle, 'random'>, string[]> = {
  fighter: ['drowned-crown', 'tide-turned', 'salt-in-the-wound'],
  diplomat: ['quiet-pact', 'tide-turned', 'price-paid'],
  sneak: ['last-ships', 'quiet-pact', 'price-paid'],
  pacifist: ['tide-turned', 'price-paid', 'quiet-pact'],
};

/** Settles the finale the way a player of this style would. */
export function settleFinaleForBot(style: BotStyle) {
  return (ctx: EngineContext, state: WorldState): WorldState => {
    const options = finaleOptions(ctx, state, loadEndings(ctx.seed.genre));
    let pick = options.endings[0]!.id;
    if (!options.automatic) {
      if (style === 'random') {
        pick = new Rng(`${ctx.seed.seedCode}/bot-ending`).pick(options.endings).id;
      } else {
        const offered = new Set(options.endings.map((e) => e.id));
        pick = ENDING_TASTE[style].find((id) => offered.has(id)) ?? pick;
      }
    }
    return applyAction(ctx, state, { type: 'choose-ending', endingId: pick }).state;
  };
}
