/**
 * Plays an Event's effects on the World state (mutating it) and writes its
 * flavor line to the journal. Every effect is one the game already knows how
 * to play; targets are chosen here by code, never by the Director.
 */
import { enemyCountFor } from '../combat/stats.js';
import type { Route } from '../runSeed.js';
import { currentBeat, makeChase, makeFight, runtimeRng } from '../world/actions.js';
import { effectiveSeed, finalReachableNow } from '../world/progress.js';
import {
  addJournal,
  clamp,
  PRESSURE_MAX,
  rememberForNpc,
  unavailableNpcs,
  type StoryTick,
} from '../world/state.js';
import type { DirectorInput } from './director.js';
import type { EventDef } from './events.js';

/** Mutates `input.state`. Returns follow-up Story ticks. */
export function applyEffects(input: DirectorInput, event: EventDef): StoryTick[] {
  const { ctx, state } = input;
  const { seed } = ctx;
  const rng = runtimeRng(state, `event-${event.id}`);
  const ticks: StoryTick[] = [];
  const names: Record<string, string> = {
    clock: ctx.pack.meta.displayNames.pressureClock,
    threat: ctx.pack.meta.displayNames.threat,
    region: seed.regions.find((r) => r.id === state.location)!.name,
  };
  const gone = unavailableNpcs(state);
  const aliveNpcs = seed.npcs.filter((n) => !n.isAntagonist && !gone.has(n.id));
  const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  for (const effect of event.effects) {
    switch (effect.kind) {
      case 'pressure':
        state.pressure = clamp(state.pressure + effect.delta, 0, PRESSURE_MAX);
        break;

      case 'faction-stance': {
        const ids = Object.keys(state.factions);
        if (!ids.length) break;
        let id: string;
        if (effect.target === 'antagonist') {
          const antagonist = seed.npcs.find((n) => n.isAntagonist)!;
          id = antagonist.factionId ?? rng.pick(ids);
        } else if (effect.target === 'friendliest') {
          id = [...ids].sort((a, b) => state.factions[b]!.stance - state.factions[a]!.stance)[0]!;
        } else if (effect.target === 'most-hostile') {
          id = [...ids].sort((a, b) => state.factions[a]!.stance - state.factions[b]!.stance)[0]!;
        } else {
          id = rng.pick(ids);
        }
        state.factions[id]!.stance = clamp(state.factions[id]!.stance + effect.delta, -3, 3);
        names.faction ??= seed.factions.find((f) => f.id === id)!.name;
        break;
      }

      case 'npc-trust': {
        let pool = aliveNpcs;
        if (effect.target === 'random-ally') pool = aliveNpcs.filter((n) => state.allies.includes(n.id));
        if (effect.target === 'companion') pool = aliveNpcs.filter((n) => state.npcs[n.id]!.inParty);
        if (!pool.length) break;
        const npc = rng.pick(pool);
        const s = state.npcs[npc.id]!;
        s.trust = clamp(s.trust + effect.delta, -3, 5);
        rememberForNpc(state, npc.id, `${event.id.replace(/-/g, ' ')}`);
        names.npc ??= npc.name;
        break;
      }

      case 'chase': {
        if (state.pendingFight || state.pendingChase) break;
        if (effect.stakes === 'clue' && seed.truth.clueFactIds.every((f) => state.knownFacts.includes(f))) break;
        state.pendingChase = makeChase(ctx, state, 'pursue', { kind: 'event', eventId: event.id, stakes: effect.stakes }, state.location);
        break;
      }

      case 'spawn-encounter': {
        // At most one active Encounter per Region, so enemies never pile up in one place.
        const hasActive = (regionId: string) =>
          state.encounters.some((e) => e.regionId === regionId && e.status === 'active');
        const open = seed.regions.filter((r) => state.openRegions.includes(r.id));
        const freeRegions = open.filter((r) => !hasActive(r.id));
        if (effect.where === 'random-open' && !effect.immediate && freeRegions.length === 0) break;
        const region =
          effect.where === 'current'
            ? seed.regions.find((r) => r.id === state.location)!
            : rng.pick(effect.immediate ? open : freeRegions);
        names.region = region.name;
        // Ambushes scale with the party; placed Encounters use the Event's size.
        const rolled = rng.int(effect.size[0], Math.max(effect.size[0], effect.size[1]));
        const size = effect.immediate ? Math.min(rolled, enemyCountFor(state.party.length, 0)) : rolled;
        if (effect.immediate) {
          if (!state.pendingFight) {
            state.pendingFight = makeFight(ctx, state, { kind: 'event', eventId: event.id }, region.id, {
              size,
              tierBonus: effect.tierBonus,
            });
          }
        } else {
          const template = ctx.pack.regions.find((t) => t.id === region.templateId)!;
          state.encounters.push({
            id: `encounter-d${state.encounters.length + 1}`,
            regionId: region.id,
            spot: rng.pick(template.encounterSpots),
            enemyIds: Array.from({ length: size }, () => rng.pick(template.enemies)),
            tier: region.depth + effect.tierBonus,
            status: 'active',
            dynamic: true,
          });
        }
        break;
      }

      case 'reveal-clue': {
        const unknown = seed.truth.clueFactIds.filter((f) => !state.knownFacts.includes(f));
        if (!unknown.length) break;
        const fact = unknown[0]!;
        state.knownFacts.push(fact);
        addJournal(state, 'clue', seed.facts.find((f) => f.id === fact)!.text);
        break;
      }

      case 'heal-party':
        for (const m of state.party) m.hp = clamp(Math.round(m.hp + m.maxHp * effect.fraction), 0, m.maxHp);
        break;

      case 'restore-resource':
        for (const m of state.party) {
          m.resource = clamp(Math.round(m.resource + m.maxResource * effect.fraction), 0, m.maxResource);
        }
        break;

      case 'open-route': {
        const beat = currentBeat(seed, state);
        if (!beat || beat.final) break;
        const eff = effectiveSeed(seed, state);
        const previous = beat.index > 0 ? eff.beats[beat.index - 1]! : null;
        const homes = beat.routes.map((r) => r.regionId).filter((id) => state.openRegions.includes(id));
        const regionId = homes.includes(state.location) ? state.location : (homes[0] ?? state.location);
        const route: Route = {
          id: `${beat.id}-relief-${state.extraRoutes.length + 1}`,
          approach: effect.approach,
          text: `${beat.title}: take the quieter way you were shown`,
          regionId,
          requires: previous ? [{ kind: 'beat', id: previous.id }] : [],
        };
        state.extraRoutes.push({ owner: { kind: 'beat', id: beat.id }, route, reason: 'relief' });
        names.region = seed.regions.find((r) => r.id === regionId)!.name;
        break;
      }

      case 'npc-dies': {
        const id = pickExpendableNpc({ ...input, state });
        if (!id) break;
        const s = state.npcs[id]!;
        s.alive = false;
        state.ledger.deaths.push(id);
        names.npc = seed.npcs.find((n) => n.id === id)!.name;
        ticks.push({ kind: 'npc-died', subject: id });
        break;
      }

      case 'npc-moves': {
        const movable = aliveNpcs.filter((n) => !state.npcs[n.id]!.inParty);
        const open = seed.regions.filter((r) => state.openRegions.includes(r.id) && r.kind !== 'deep');
        if (!movable.length || open.length < 2) break;
        const npc = rng.pick(movable);
        const to = rng.pick(open.filter((r) => r.id !== state.npcs[npc.id]!.regionId));
        // Moving must not strand a Route that needs this NPC at home: their Routes
        // happen wherever the Route says, and talking to them works where they are.
        state.npcs[npc.id]!.regionId = to.id;
        names.npc = npc.name;
        names.region = to.name;
        break;
      }

      case 'betrayal': {
        const npcId = seed.twist.npcId;
        const npc = seed.npcs.find((n) => n.id === npcId)!;
        const s = state.npcs[npcId]!;
        names.npc = npc.name;
        if (!state.knownFacts.includes(seed.twist.factId)) state.knownFacts.push(seed.twist.factId);
        addJournal(state, 'clue', seed.facts.find((f) => f.id === seed.twist.factId)!.text);
        if (seed.twist.betrayal === 'none') {
          s.trust = clamp(s.trust - 1, -3, 5);
          state.flags.push('twist-revealed');
          break;
        }
        s.betrayed = true;
        s.inParty = false;
        state.party = state.party.filter((m) => m.id !== npcId);
        state.ledger.betrayals.push(npcId);
        state.flags.push('twist-revealed');
        ticks.push({ kind: 'npc-changed-sides', subject: npcId });
        if (seed.twist.betrayal === 'fight' && !state.pendingFight) {
          if (npc.trueForm) s.revealed = true;
          const bossClass = npc.trueForm?.classId ?? npc.classId ?? seed.antagonist.classId;
          state.pendingFight = makeFight(ctx, state, { kind: 'betrayal', npcId }, state.location, {
            // The betrayer brings help, one per remaining Companion.
            size: state.party.length - 1,
            tierBonus: 0,
            bossNpcIds: [npcId],
            bossClassIds: [bossClass],
          });
        } else {
          state.pressure = clamp(state.pressure + 1, 0, PRESSURE_MAX);
        }
        break;
      }

      case 'set-flag':
        if (!state.flags.includes(effect.flag)) state.flags.push(effect.flag);
        break;
    }
  }

  // Default names for flavor lines that mention someone or some faction we did not pick.
  names.npc ??= aliveNpcs.length ? rng.pick(aliveNpcs).name : 'someone';
  names.faction ??= seed.factions.length ? rng.pick(seed.factions).name : 'someone';
  const variants = ctx.library.flavor[event.id] ?? [event.id];
  const line = rng.pick(variants).replace(/\{(\w+)\}/g, (w, k: string) => names[k] ?? w);
  addJournal(state, 'event', capital(line));
  return ticks;
}

/** A Key NPC whose death would still leave the Run winnable, or null. */
export function pickExpendableNpc(input: DirectorInput): string | null {
  const { ctx, state } = input;
  const options = ctx.seed.npcs.filter((n) => {
    const s = state.npcs[n.id]!;
    return !n.isAntagonist && n.id !== ctx.seed.twist.npcId && s.alive && !s.betrayed && !s.inParty;
  });
  for (const npc of runtimeRng(state, 'expendable').shuffle(options)) {
    if (finalReachableNow(ctx.seed, state, { unavailableNpcs: new Set([npc.id]) })) return npc.id;
  }
  return null;
}
