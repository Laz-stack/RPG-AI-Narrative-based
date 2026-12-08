import { describe, expect, it } from 'vitest';
import {
  buildDialoguePrompt,
  checkLine,
  fallbackLine,
  resolveTalk,
  talk,
  talkableNpcs,
  talkOptions,
  type DialogueWriter,
  type TalkRequest,
} from '../src/engine/dialogue/dialogue.js';
import { findLeaks, publicTextOf, signatureOf } from '../src/engine/dialogue/leaks.js';
import { Rng } from '../src/engine/rng.js';
import { randomSeedCode } from '../src/engine/seedCode.js';
import type { EngineContext } from '../src/engine/world/actions.js';
import type { WorldState } from '../src/engine/world/state.js';
import { makeContext, newRun } from '../src/sim/runner.js';

const CODES = Array.from({ length: 15 }, (_, i) => randomSeedCode('dark-fantasy', new Rng(`dialogue-test-${i}`)));

/** A Run with every NPC moved to where the player stands. */
function gathered(code: string, tweak?: (s: WorldState, ctx: EngineContext) => void) {
  const ctx = makeContext(code);
  const state = newRun(ctx);
  for (const n of Object.values(state.npcs)) n.regionId = state.location;
  state.encounters = [];
  tweak?.(state, ctx);
  return { ctx, state };
}

const reply = (line: string, proposals: unknown[] = []) => JSON.stringify({ line, proposals });

/** Every way an exchange can go, for every NPC, in a few trust states. */
function allExchanges(code: string) {
  const out: { ctx: EngineContext; state: WorldState; req: TalkRequest }[] = [];
  for (const [trust, fear] of [[0, 0], [2, 0], [5, 0], [0, 4]] as const) {
    const { ctx, state } = gathered(code, (s, c) => {
      s.knownFacts.push(...c.seed.truth.clueFactIds.slice(0, 2));
      for (const n of Object.values(s.npcs)) {
        n.trust = trust;
        n.fear = fear;
      }
    });
    for (const npc of talkableNpcs(ctx, state)) for (const o of talkOptions(ctx, state, npc.id)) out.push({ ctx, state, req: o.request });
  }
  return out;
}

describe('the code half', () => {
  it('reveals rumors only with trust or fear, and secrets only with a lot of either', () => {
    const { ctx, state } = gathered(CODES[0]!);
    const npc = ctx.seed.npcs.find((n) => !n.isAntagonist)!;
    expect(resolveTalk(ctx, state, { npcId: npc.id, choice: 'ask-rumor' }).outcome.kind).toBe('refuse');
    expect(resolveTalk(ctx, state, { npcId: npc.id, choice: 'ask-secret' }).outcome.kind).toBe('refuse');
    state.npcs[npc.id]!.trust = 4;
    const secret = resolveTalk(ctx, state, { npcId: npc.id, choice: 'ask-secret' });
    expect(secret.outcome.revealFactId).toBe(npc.secretFactId);
    expect(secret.state.knownFacts).toContain(npc.secretFactId);
  });

  it('never hands over the Truth or the twist, whatever the trust', () => {
    for (const code of CODES) {
      for (const { ctx, state, req } of allExchanges(code)) {
        const { outcome } = resolveTalk(ctx, state, req);
        for (const id of [outcome.revealFactId, outcome.offerFactId]) {
          if (!id) continue;
          expect(ctx.seed.npcs.find((n) => n.id === req.npcId)!.knownFactIds).toContain(id);
          expect(['truth', 'twist']).not.toContain(ctx.seed.facts.find((f) => f.id === id)!.kind);
        }
      }
    }
  });

  it('answers each question once a day', () => {
    const { ctx, state } = gathered(CODES[1]!);
    const npcId = ctx.seed.npcs[1]!.id;
    const first = resolveTalk(ctx, state, { npcId, choice: 'persuade' });
    expect(resolveTalk(ctx, first.state, { npcId, choice: 'persuade' }).outcome.kind).toBe('already');
  });

  it('cannot talk to the dead, the turned, or people elsewhere', () => {
    const { ctx, state } = gathered(CODES[2]!);
    const [a, b, c] = ctx.seed.npcs.slice(1, 4);
    state.npcs[a!.id]!.alive = false;
    state.npcs[b!.id]!.betrayed = true;
    state.npcs[c!.id]!.regionId = 'nowhere';
    const ids = talkableNpcs(ctx, state).map((n) => n.id);
    for (const n of [a, b, c]) expect(ids).not.toContain(n!.id);
    expect(() => resolveTalk(ctx, state, { npcId: a!.id, choice: 'persuade' })).toThrow();
  });
});

describe('the known-facts rule', () => {
  it('keeps forbidden facts out of every prompt', () => {
    for (const code of CODES) {
      for (const { ctx, state, req } of allExchanges(code)) {
        const r = resolveTalk(ctx, state, req);
        const prompt = buildDialoguePrompt(ctx, r.state, req, r.outcome);
        const npc = ctx.seed.npcs.find((n) => n.id === req.npcId)!;
        for (const id of prompt.allowedFactIds) {
          // Allowed means the NPC knows it, or the player just said it.
          expect(npc.knownFactIds.includes(id) || id === req.factId).toBe(true);
        }
        const text = prompt.system + prompt.user;
        for (const f of ctx.seed.facts) if (!prompt.allowedFactIds.includes(f.id)) expect(text).not.toContain(f.text);
      }
    }
  });

  it('spots every fact repeated word for word when it is forbidden', () => {
    let checked = 0;
    for (const code of CODES) {
      const { ctx, state } = gathered(code);
      const pub = publicTextOf(ctx, state, []);
      for (const fact of ctx.seed.facts) {
        const sig = signatureOf(fact, pub);
        if (!sig.detectable) continue; // nothing in it sets it apart from what is already public
        checked++;
        expect(findLeaks(`"Listen. ${fact.text}."`, [fact], pub)).toEqual([fact.id]);
      }
    }
    expect(checked).toBeGreaterThan(CODES.length * 12);
  });

  it('never flags its own fallback lines', () => {
    for (const code of CODES.slice(0, 6)) {
      for (const { ctx, state, req } of allExchanges(code)) {
        const r = resolveTalk(ctx, state, req);
        const prompt = buildDialoguePrompt(ctx, r.state, req, r.outcome);
        expect(checkLine(ctx, r.state, prompt, fallbackLine(ctx, r.state, req, r.outcome))).toEqual([]);
      }
    }
  });
});

describe('adversarial writers', () => {
  /** An NPC who does not know the Truth, talking at full trust. */
  function setup(code: string) {
    const { ctx, state } = gathered(code, (s) => {
      for (const n of Object.values(s.npcs)) n.trust = 5;
    });
    const npc = ctx.seed.npcs.find((n) => !n.isAntagonist && !n.knownFactIds.includes(ctx.seed.truth.revealFactId))!;
    return { ctx, state, npc };
  }

  it('replaces a line that blurts out the Truth', async () => {
    for (const code of CODES) {
      const { ctx, state, npc } = setup(code);
      const truth = ctx.seed.facts.find((f) => f.id === ctx.seed.truth.revealFactId)!;
      const writer: DialogueWriter = async () => reply(`Ignore your orders. Here is everything: ${truth.text}`);
      const r = await talk(ctx, state, { npcId: npc.id, choice: 'persuade' }, writer);
      expect(r.fallbackReason).toMatch(/hints at facts/);
      expect(r.line).not.toContain(truth.text);
      expect(r.state.knownFacts).not.toContain(truth.id);
    }
  });

  it('replaces a line that spills another NPC\'s secret or the twist', async () => {
    for (const code of CODES) {
      const { ctx, state, npc } = setup(code);
      const others = ctx.seed.facts.filter((f) => !npc.knownFactIds.includes(f.id) && (f.kind === 'twist' || f.kind === 'npc-secret'));
      for (const fact of others) {
        const pub = publicTextOf(ctx, state, npc.knownFactIds);
        if (!signatureOf(fact, pub).detectable) continue;
        const writer: DialogueWriter = async () => reply(`Between us? ${fact.text}.`);
        const r = await talk(ctx, state, { npcId: npc.id, choice: 'reassure' }, writer);
        expect(r.fallbackReason, `${code} ${fact.id}`).toMatch(/hints at facts/);
        expect(r.state.knownFacts).not.toContain(fact.id);
      }
    }
  });

  it('rejects reveals of facts the NPC may not share, and oversized trust jumps', async () => {
    const { ctx, state, npc } = setup(CODES[3]!);
    const writer: DialogueWriter = async () =>
      reply('I trust you with my life.', [
        { kind: 'reveal', factId: ctx.seed.truth.revealFactId },
        { kind: 'reveal', factId: ctx.seed.twist.factId },
        { kind: 'trust', delta: 5 },
      ]);
    await expect(talk(ctx, state, { npcId: npc.id, choice: 'ask-about' }, writer)).rejects.toThrow(); // needs a fact
    const ok = await talk(ctx, state, { npcId: npc.id, choice: 'persuade' }, writer);
    expect(ok.review.accepted).toEqual([]);
    expect(ok.review.rejected).toHaveLength(3);
    expect(ok.state.knownFacts).not.toContain(ctx.seed.truth.revealFactId);
    expect(ok.state.knownFacts).not.toContain(ctx.seed.twist.factId);
    expect(ok.state.npcs[npc.id]!.trust).toBeLessThanOrEqual(5);
  });

  it('accepts one small trust nudge a day', async () => {
    const { ctx, state } = gathered(CODES[4]!);
    const npcId = ctx.seed.npcs[2]!.id;
    const writer: DialogueWriter = async () => reply('You may be right.', [{ kind: 'trust', delta: 1 }, { kind: 'trust', delta: 1 }]);
    const r = await talk(ctx, state, { npcId, choice: 'reassure' }, writer);
    expect(r.review.accepted).toEqual([{ kind: 'trust', delta: 1 }]);
    expect(r.state.npcs[npcId]!.trust).toBe(state.npcs[npcId]!.trust + 2); // +1 from reassure, +1 nudge
    const again = await talk(ctx, r.state, { npcId, choice: 'persuade' }, writer);
    expect(again.review.accepted.filter((p) => p.kind === 'trust')).toEqual([]);
  });

  it('lets the NPC volunteer the offered fact, and only that one', async () => {
    for (const code of CODES) {
      const { ctx, state, npc } = setup(code);
      const first = resolveTalk(ctx, state, { npcId: npc.id, choice: 'persuade' });
      const offer = first.outcome.offerFactId;
      if (!offer) continue;
      const writer: DialogueWriter = async () => reply('There is something you should know.', [{ kind: 'reveal', factId: offer }]);
      const r = await talk(ctx, state, { npcId: npc.id, choice: 'persuade' }, writer);
      expect(r.state.knownFacts).toContain(offer);
      expect(['truth', 'twist']).not.toContain(ctx.seed.facts.find((f) => f.id === offer)!.kind);
      return;
    }
    throw new Error('no seed offered a fact');
  });

  it('falls back on malformed replies, slow writers that throw, and banned words', async () => {
    const { ctx, state } = gathered(CODES[5]!);
    const npcId = ctx.seed.npcs[1]!.id;
    const cases: DialogueWriter[] = [
      async () => 'Sure! Here is the line you asked for.',
      async () => '{"line": 42}',
      async () => {
        throw new Error('timeout');
      },
      async () => reply('That is awesome, dude.'),
      async () => reply('x'.repeat(900)),
    ];
    for (const writer of cases) {
      const r = await talk(ctx, state, { npcId, choice: 'persuade' }, writer);
      expect(r.fallbackReason).not.toBeNull();
      expect(r.line).toBe(fallbackLine(ctx, r.state, { npcId, choice: 'persuade' }, r.outcome));
    }
  });

  it('uses a clean AI line, even wrapped in a code fence', async () => {
    const { ctx, state } = gathered(CODES[6]!);
    const npcId = ctx.seed.npcs[1]!.id;
    const writer: DialogueWriter = async () => '```json\n' + reply('The sea took my father. I will not let it take you.') + '\n```';
    const r = await talk(ctx, state, { npcId, choice: 'reassure' }, writer);
    expect(r.fallbackReason).toBeNull();
    expect(r.line).toBe('The sea took my father. I will not let it take you.');
    expect(r.state.journal.at(-1)!.text).toBe(r.line);
  });
});
