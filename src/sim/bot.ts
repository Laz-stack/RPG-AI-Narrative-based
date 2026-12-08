/**
 * Bot players for simulating whole Runs. Each bot has a play style that sets
 * which Approaches it prefers. Bots only use `availableActions`, the same
 * menu a human gets, so they test the real rules.
 */
import type { Approach } from '../engine/content/schema.js';
import { routeAvailable } from '../engine/validate/solvability.js';
import {
  allRoutesNow,
  availableActions,
  currentBeat,
  type ActionOption,
  type EngineContext,
} from '../engine/world/actions.js';
import { progressOf, runtimeScenario } from '../engine/world/progress.js';
import type { WorldState } from '../engine/world/state.js';
import { Rng } from '../engine/rng.js';

export type BotStyle = 'fighter' | 'diplomat' | 'sneak' | 'pacifist' | 'random';
export const BOT_STYLES: BotStyle[] = ['fighter', 'diplomat', 'sneak', 'pacifist', 'random'];

const PREFERENCES: Record<Exclude<BotStyle, 'random'>, Approach[]> = {
  fighter: ['fight', 'steal', 'talk', 'sneak', 'read'],
  diplomat: ['talk', 'read', 'sneak', 'steal', 'fight'],
  sneak: ['sneak', 'steal', 'read', 'talk', 'fight'],
  pacifist: ['talk', 'read', 'sneak', 'steal'],
};

const FINALE_PREFERENCES: Record<Exclude<BotStyle, 'random'>, string[]> = {
  fighter: ['fight', 'prepared', 'ritual', 'confront'],
  diplomat: ['prepared', 'confront', 'ritual', 'fight'],
  sneak: ['ritual', 'prepared', 'confront', 'fight'],
  pacifist: ['prepared', 'ritual', 'confront'],
};

export interface Bot {
  style: BotStyle;
  choose(ctx: EngineContext, state: WorldState): ActionOption | null;
}

export function makeBot(style: BotStyle, seedLabel = 'bot'): Bot {
  const rng = new Rng(`${seedLabel}/${style}`);
  return {
    style,
    choose(ctx, state) {
      const options = availableActions(ctx, state);
      if (!options.length) return null;
      const prefs = style === 'random' ? rng.shuffle(PREFERENCES.diplomat.concat('fight')) : PREFERENCES[style];
      const finalePrefs = style === 'random' ? rng.shuffle(FINALE_PREFERENCES.fighter) : FINALE_PREFERENCES[style];
      const rank = (a: string) => {
        const i = prefs.indexOf(a as Approach);
        return i < 0 ? 99 : i;
      };
      const allowed = (o: ActionOption) => style !== 'pacifist' || !o.tags.includes('fight') || o.tags.includes('travel');
      const usable = options.filter(allowed);

      // Enemies in the way.
      const enc = usable.filter((o) => o.tags.includes('encounter'));
      if (enc.length) {
        const best = [...enc].sort((a, b) => rank(a.tags[1]!) - rank(b.tags[1]!))[0]!;
        if (style === 'random') return rng.pick(enc);
        return best;
      }
      // Grow the party.
      const recruit = usable.find((o) => o.tags.includes('recruit'));
      if (recruit) return recruit;

      // Rest when badly hurt, and before the last battle.
      const hp = state.party.reduce((a, m) => a + m.hp, 0) / state.party.reduce((a, m) => a + m.maxHp, 0);
      const restOption = usable.find((o) => o.tags.includes('rest'));
      const atFinale = usable.some((o) => o.tags.includes('finale') && o.tags.includes('fight'));
      if (restOption && (hp < 0.45 || (atFinale && hp < 0.9))) return restOption;

      // Win over a would-be Companion when they're right here.
      const companionFavor = usable.find((o) => {
        if (!o.tags.includes('favor') || o.action.type !== 'route') return false;
        const npc = ctx.seed.npcs.find((n) => n.id === (o.action as { routeId: string }).routeId.replace(/^favor-/, ''));
        return !!npc?.classId && state.party.length < 3;
      });
      if (companionFavor) return companionFavor;

      const beat = currentBeat(ctx.seed, state);
      const story = usable.filter((o) => o.tags.includes('route') && o.tags.includes('beat'));
      if (beat?.final) {
        const fin = story
          .filter((o) => o.tags.includes('finale'))
          .sort((a, b) => finalePrefs.indexOf(a.tags.at(-1)!) - finalePrefs.indexOf(b.tags.at(-1)!));
        // A prepared or ritual finale is worth a little extra effort first.
        const prepNeeded = !fin.some((o) => ['prepared', 'ritual'].includes(o.tags.at(-1)!));
        if (fin.length && !(style !== 'fighter' && prepNeeded && state.clock.minutes < 40 && findErrand(ctx, state, usable))) {
          return fin[0]!;
        }
      } else if (story.length) {
        return [...story].sort((a, b) => rank(a.tags[2]!) - rank(b.tags[2]!))[0]!;
      }

      const errand = findErrand(ctx, state, usable);
      if (errand) return errand;

      const travel = travelToward(ctx, state, usable, style);
      if (travel) return travel;
      return usable.find((o) => o.tags.includes('rest')) ?? null;
    },
  };
}

/** Chests, favors and Locks that are usable right here. */
function findErrand(ctx: EngineContext, state: WorldState, usable: ActionOption[]): ActionOption | null {
  const chest = usable.find((o) => o.tags.includes('chest'));
  if (chest) return chest;
  const lock = usable.find((o) => o.tags.includes('lock'));
  if (lock) return lock;
  const favor = usable.find((o) => {
    if (!o.tags.includes('favor') || o.action.type !== 'route') return false;
    return favorWorthDoing(ctx, state, o.action.routeId.replace(/^favor-/, ''));
  });
  if (favor) return favor;
  return null;
}

/** Only favors that matter: a possible Companion, or an ally some open Route needs. */
function favorWorthDoing(ctx: EngineContext, state: WorldState, npcId: string): boolean {
  const neededAllies = new Set(
    allRoutesNow(ctx.seed, state).flatMap(({ route }) => route.requires.filter((r) => r.kind === 'ally').map((r) => r.id)),
  );
  const npc = ctx.seed.npcs.find((n) => n.id === npcId);
  return neededAllies.has(npcId) || (!!npc?.classId && state.party.length < 3);
}

/** One step toward the nearest Region with something useful to do. */
function travelToward(ctx: EngineContext, state: WorldState, usable: ActionOption[], style: BotStyle): ActionOption | null {
  const { seed } = ctx;
  const progress = progressOf(state);
  const scenario = runtimeScenario(state);
  const wanted = new Set<string>();
  const beat = currentBeat(seed, state);
  for (const { route, owner } of allRoutesNow(seed, state)) {
    if (owner.kind === 'beat' && owner.id !== beat?.id) continue;
    if (owner.kind === 'favor' && !favorWorthDoing(ctx, state, owner.id)) continue;
    if (style === 'pacifist' && route.approach === 'fight') continue;
    if (!state.openRegions.includes(route.regionId)) continue;
    if (routeAvailable(route, progress, scenario)) wanted.add(route.regionId);
  }
  for (const item of seed.items) {
    if (!state.items.includes(item.id) && state.openRegions.includes(item.regionId)) wanted.add(item.regionId);
  }
  for (const npc of seed.npcs) {
    const s = state.npcs[npc.id]!;
    if (npc.classId && state.allies.includes(npc.id) && !s.inParty && s.alive && !s.betrayed && state.party.length < 3) {
      wanted.add(s.regionId);
    }
  }
  wanted.delete(state.location);
  if (!wanted.size) return null;

  // Breadth-first search over open Regions.
  const neighbours = (id: string) => {
    const r = seed.regions.find((x) => x.id === id)!;
    const out = seed.regions.filter((x) => x.parentId === id).map((x) => x.id);
    if (r.parentId) out.push(r.parentId);
    return out.filter((x) => state.openRegions.includes(x));
  };
  const prev = new Map<string, string | null>([[state.location, null]]);
  const queue = [state.location];
  let target: string | null = null;
  while (queue.length) {
    const cur = queue.shift()!;
    if (wanted.has(cur)) {
      target = cur;
      break;
    }
    for (const n of neighbours(cur)) {
      if (!prev.has(n)) {
        prev.set(n, cur);
        queue.push(n);
      }
    }
  }
  if (!target) return null;
  let stepTo = target;
  while (prev.get(stepTo) !== state.location) stepTo = prev.get(stepTo)!;
  return usable.find((o) => o.action.type === 'travel' && o.action.regionId === stepTo) ?? null;
}
