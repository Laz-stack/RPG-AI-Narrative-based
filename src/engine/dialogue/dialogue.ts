/**
 * NPC dialogue.
 *
 * Code decides what a conversation does (who reveals what, how trust and fear
 * move); the AI only writes the NPC's line and may propose small changes,
 * which code approves or rejects. The known-facts rule is enforced three ways:
 *   1. the prompt holds only facts this NPC may say right now;
 *   2. proposals to reveal anything else are rejected;
 *   3. the reply is checked for hints of forbidden facts, and replaced by a
 *      pre-written line if it leaks one.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CONTENT_ROOT } from '../content/loader.js';
import { Rng } from '../rng.js';
import type { Fact, KeyNpc } from '../runSeed.js';
import type { GenreId } from '../seedCode.js';
import { advanceTime, type EngineContext } from '../world/actions.js';
import { addJournal, clamp, rememberForNpc, type StoryTick, type WorldState } from '../world/state.js';
import { findLeaks, publicTextOf } from './leaks.js';

export const CHOICE_KINDS = ['ask-rumor', 'ask-secret', 'ask-about', 'persuade', 'reassure', 'threaten'] as const;
export type ChoiceKind = (typeof CHOICE_KINDS)[number];

export const OUTCOME_KINDS = [
  'reveal',
  'reveal-secret',
  'refuse',
  'nothing-new',
  'confirm',
  'unknown',
  'persuaded',
  'unmoved',
  'reassured',
  'threatened',
  'threat-reveal',
  'already',
] as const;
export type OutcomeKind = (typeof OUTCOME_KINDS)[number];

const lineList = z.array(z.string().min(1)).min(1);
export const DialogueTableSchema = z.object({
  choices: z.record(z.enum(CHOICE_KINDS), z.string().min(1)),
  lines: z.record(z.enum(OUTCOME_KINDS), lineList),
  memories: z.record(z.string(), z.string()),
});
export type DialogueTable = z.infer<typeof DialogueTableSchema>;

const tables = new Map<GenreId, DialogueTable>();
export function loadDialogue(genre: GenreId): DialogueTable {
  let table = tables.get(genre);
  if (!table) {
    table = DialogueTableSchema.parse(JSON.parse(readFileSync(join(CONTENT_ROOT, genre, 'dialogue.json'), 'utf8')));
    for (const k of CHOICE_KINDS) if (!table.choices[k]) throw new Error(`dialogue.json: no label for choice ${k}`);
    for (const k of OUTCOME_KINDS) if (!table.lines[k]) throw new Error(`dialogue.json: no fallback lines for ${k}`);
    tables.set(genre, table);
  }
  return table;
}

/** Real play minutes one exchange takes. */
export const TALK_MINUTES = 0.5;
/** Trust needed before an NPC shares rumors; fear can stand in for it. */
export const TRUST_TO_SHARE = 1;
export const FEAR_TO_SHARE = 2;
/** Trust (or fear) needed before an NPC gives up their own secret. */
export const TRUST_FOR_SECRET = 4;
export const FEAR_FOR_SECRET = 4;
/** Trust at which an NPC may volunteer something, at the AI's discretion. */
export const TRUST_TO_VOLUNTEER = 2;
export const MAX_LINE_LENGTH = 400;

export interface TalkRequest {
  npcId: string;
  choice: ChoiceKind;
  /** For ask-about: the fact the player asks about (one the player knows). */
  factId?: string;
}

export interface TalkOption {
  request: TalkRequest;
  label: string;
}

export interface TalkOutcome {
  kind: OutcomeKind;
  /** The fact code decided to reveal, if any. */
  revealFactId: string | null;
  trustDelta: number;
  fearDelta: number;
  /** A fact the AI may choose to share (only offered at high trust). */
  offerFactId: string | null;
}

/** Facts that dialogue may ever hand over: never the Truth or the twist, which the story reveals. */
function revealable(fact: Fact | undefined): boolean {
  return !!fact && fact.kind !== 'truth' && fact.kind !== 'twist';
}

/** Key NPCs the player can talk to now: alive, not turned, and here or in the party. */
export function talkableNpcs(ctx: EngineContext, state: WorldState): KeyNpc[] {
  if (state.status.kind !== 'playing' || state.pendingFight) return [];
  return ctx.seed.npcs.filter((n) => {
    const s = state.npcs[n.id];
    return s && s.alive && !s.betrayed && (s.inParty || s.regionId === state.location);
  });
}

export function talkOptions(ctx: EngineContext, state: WorldState, npcId: string): TalkOption[] {
  const npc = ctx.seed.npcs.find((n) => n.id === npcId);
  if (!npc || !talkableNpcs(ctx, state).some((n) => n.id === npcId)) return [];
  const table = loadDialogue(ctx.seed.genre);
  const fill = (t: string, extra: Record<string, string> = {}) =>
    t.replace(/\{(\w+)\}/g, (w, k: string) => ({ threat: ctx.pack.meta.displayNames.threat, want: npc.want, fear: npc.fear, ...extra })[k] ?? w);
  const out: TalkOption[] = [];
  for (const choice of CHOICE_KINDS) {
    if (choice === 'ask-about') {
      for (const factId of state.knownFacts) {
        const fact = ctx.seed.facts.find((f) => f.id === factId);
        if (fact?.kind !== 'clue') continue;
        out.push({ request: { npcId, choice, factId }, label: fill(table.choices[choice], { fact: fact.text }) });
      }
    } else {
      out.push({ request: { npcId, choice }, label: fill(table.choices[choice]) });
    }
  }
  return out;
}

function onceKey(state: WorldState, req: TalkRequest): string {
  return `talk:${req.npcId}:${req.choice}${req.factId ? `:${req.factId}` : ''}:${state.clock.day}`;
}

/**
 * The code half of a conversation: decides the outcome and applies it.
 * Deterministic for a given state.
 */
export function resolveTalk(ctx: EngineContext, prev: WorldState, req: TalkRequest): { state: WorldState; outcome: TalkOutcome; ticks: StoryTick[] } {
  if (!talkOptions(ctx, prev, req.npcId).some((o) => JSON.stringify(o.request) === JSON.stringify(req))) {
    throw new Error(`Cannot talk like that now: ${JSON.stringify(req)}`);
  }
  const state = structuredClone(prev);
  const ticks: StoryTick[] = [];
  const npc = ctx.seed.npcs.find((n) => n.id === req.npcId)!;
  const npcState = state.npcs[npc.id]!;
  const fact = (id: string) => ctx.seed.facts.find((f) => f.id === id);
  const shareable = npc.knownFactIds.filter((id) => id !== npc.secretFactId && revealable(fact(id)) && !state.knownFacts.includes(id));
  // Clues first: they move the story.
  shareable.sort((a, b) => Number(fact(b)?.kind === 'clue') - Number(fact(a)?.kind === 'clue'));

  const outcome: TalkOutcome = { kind: 'refuse', revealFactId: null, trustDelta: 0, fearDelta: 0, offerFactId: null };
  const key = onceKey(state, req);
  if (state.flags.includes(key)) {
    outcome.kind = 'already';
  } else {
    state.flags.push(key);
    switch (req.choice) {
      case 'ask-rumor': {
        const willing = npcState.trust >= TRUST_TO_SHARE || npcState.fear >= FEAR_TO_SHARE;
        if (!willing) outcome.kind = 'refuse';
        else if (!shareable.length) outcome.kind = 'nothing-new';
        else {
          outcome.kind = 'reveal';
          outcome.revealFactId = shareable[0]!;
        }
        break;
      }
      case 'ask-secret': {
        const secretKnown = state.knownFacts.includes(npc.secretFactId);
        if (secretKnown) outcome.kind = 'nothing-new';
        else if (npcState.trust >= TRUST_FOR_SECRET || npcState.fear >= FEAR_FOR_SECRET) {
          outcome.kind = 'reveal-secret';
          outcome.revealFactId = npc.secretFactId;
        } else outcome.kind = 'refuse';
        break;
      }
      case 'ask-about':
        outcome.kind = npc.knownFactIds.includes(req.factId!) ? 'confirm' : 'unknown';
        break;
      case 'persuade': {
        const chance = clamp(0.35 + 0.1 * npcState.trust - 0.1 * npcState.fear, 0.1, 0.85);
        const roll = new Rng(`${state.seedCode}/talk/${npc.id}/${state.clock.day}/${state.clock.tick}`).next();
        outcome.kind = roll < chance ? 'persuaded' : 'unmoved';
        outcome.trustDelta = outcome.kind === 'persuaded' ? 1 : 0;
        break;
      }
      case 'reassure': {
        // A promise works once; repeating it is just words.
        const everKey = `talk:${npc.id}:reassured`;
        if (state.flags.includes(everKey) || npcState.fear >= 2) outcome.kind = 'unmoved';
        else {
          outcome.kind = 'reassured';
          outcome.trustDelta = 1;
          state.flags.push(everKey);
        }
        break;
      }
      case 'threaten': {
        outcome.fearDelta = 1;
        outcome.trustDelta = -1;
        const willing = npcState.fear + 1 >= FEAR_TO_SHARE;
        if (willing && shareable.length) {
          outcome.kind = 'threat-reveal';
          outcome.revealFactId = shareable[0]!;
        } else outcome.kind = 'threatened';
        break;
      }
    }
  }

  npcState.trust = clamp(npcState.trust + outcome.trustDelta, -3, 5);
  npcState.fear = clamp(npcState.fear + outcome.fearDelta, 0, 5);
  if (outcome.revealFactId) learnFact(ctx, state, outcome.revealFactId, npc.name);
  if (
    !outcome.revealFactId &&
    npcState.trust >= TRUST_TO_VOLUNTEER &&
    (req.choice === 'persuade' || req.choice === 'reassure' || req.choice === 'ask-about') &&
    outcome.kind !== 'already'
  ) {
    outcome.offerFactId = shareable[0] ?? null;
  }
  const memory = loadDialogue(ctx.seed.genre).memories[outcome.kind];
  if (memory) rememberForNpc(state, npc.id, `Day ${state.clock.day}: ${memory}`);
  advanceTime(state, TALK_MINUTES, ticks);
  state.ledger.approaches.talk += 1;
  state.clock.tick += ticks.length > 0 ? 1 : 0;
  return { state, outcome, ticks };
}

function learnFact(ctx: EngineContext, state: WorldState, factId: string, fromName: string): void {
  if (state.knownFacts.includes(factId)) return;
  state.knownFacts.push(factId);
  const fact = ctx.seed.facts.find((f) => f.id === factId)!;
  addJournal(state, 'clue', `${fromName}: ${fact.text}.`);
}

// ---------------------------------------------------------------------------
// The AI half

export interface DialoguePrompt {
  system: string;
  user: string;
  /** Facts the line may mention (already shared, being revealed, or asked about). */
  allowedFactIds: string[];
  /** A fact the NPC may volunteer if it fits; sharing it needs a reveal proposal. */
  offerFactId: string | null;
}

/** Turns a prompt into the model's raw text. The AI adapter (M7) implements this. */
export type DialogueWriter = (prompt: DialoguePrompt) => Promise<string>;

export const ProposalSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('trust'), delta: z.number().int() }),
  z.object({ kind: z.literal('reveal'), factId: z.string() }),
]);
export type Proposal = z.infer<typeof ProposalSchema>;

export const ReplySchema = z.object({
  line: z.string().min(1),
  proposals: z.array(ProposalSchema).max(3).default([]),
});

/** Facts this NPC may put into words in this exchange. */
export function allowedFacts(ctx: EngineContext, after: WorldState, req: TalkRequest, outcome: TalkOutcome): string[] {
  const npc = ctx.seed.npcs.find((n) => n.id === req.npcId)!;
  const shared = npc.knownFactIds.filter((id) => after.knownFacts.includes(id));
  const out = new Set(shared);
  if (outcome.revealFactId) out.add(outcome.revealFactId);
  // The player said it out loud, so the NPC may repeat it, though it may not confirm it.
  if (req.factId) out.add(req.factId);
  if (outcome.offerFactId) out.add(outcome.offerFactId);
  return [...out];
}

const TRUST_WORDS = ['hostile', 'cold', 'wary', 'neutral', 'warming to you', 'friendly', 'loyal', 'devoted', 'devoted'];
const FEAR_WORDS = ['not afraid of you', 'a little uneasy around you', 'nervous of you', 'afraid of you', 'very afraid of you', 'terrified of you'];

const OUTCOME_GUIDE: Record<OutcomeKind, string> = {
  reveal: 'They decide to tell the player the fact marked REVEAL.',
  'reveal-secret': 'They confess their own secret, marked REVEAL.',
  refuse: 'They refuse to answer. They reveal nothing.',
  'nothing-new': 'They have nothing new to tell.',
  confirm: 'They confirm what the player asked about is true, and may add feeling, not new facts.',
  unknown: 'They do not know anything about what the player asked. They must not confirm or deny it.',
  persuaded: 'The appeal works: they warm to the player.',
  unmoved: 'The appeal does not work.',
  reassured: 'The promise comforts them.',
  threatened: 'The threat frightens or angers them. They reveal nothing.',
  'threat-reveal': 'Frightened, they give up the fact marked REVEAL.',
  already: 'They already answered this today and say so, briefly.',
};

export function buildDialoguePrompt(
  ctx: EngineContext,
  after: WorldState,
  req: TalkRequest,
  outcome: TalkOutcome,
): DialoguePrompt {
  const npc = ctx.seed.npcs.find((n) => n.id === req.npcId)!;
  const s = after.npcs[npc.id]!;
  const table = loadDialogue(ctx.seed.genre);
  const archetype = npc.archetype ? ctx.pack.archetypes.find((a) => a.id === npc.archetype)?.description : null;
  const allowed = allowedFacts(ctx, after, req, outcome);
  const factText = (id: string) => ctx.seed.facts.find((f) => f.id === id)!.text;
  const label = talkOptions(ctx, after, npc.id).find((o) => JSON.stringify(o.request) === JSON.stringify(req))?.label ?? req.choice;

  const factLines = allowed
    .filter((id) => id !== outcome.offerFactId)
    .map((id) => `- ${id === outcome.revealFactId ? 'REVEAL ' : ''}${id === req.factId && !npc.knownFactIds.includes(id) ? '(player\'s claim, unknown to you) ' : ''}${factText(id)}`);

  const system = [
    `You write one line of dialogue for a character in "${ctx.pack.meta.name}", a ${ctx.seed.genre.replace('-', ' ')} game.`,
    'Write in plain, grounded English: short sentences, no modern slang, no stage directions longer than a few words.',
    'You may only use the facts listed. Never invent new facts about the world, the plot or other people, and never hint at anything not listed.',
    'The outcome is already decided. Write the line to match it; do not change it.',
    `Reply with JSON only: {"line": string (at most ${MAX_LINE_LENGTH} characters), "proposals": [optional]}.`,
    'Proposals: {"kind":"trust","delta":1 or -1} if the exchange would change how they feel, or',
    '{"kind":"reveal","factId":"<id>"} to share the OFFER fact when it feels natural.',
  ].join('\n');

  const user = [
    `Character: ${npc.name}, ${npc.occupation}.${archetype ? ` ${archetype}` : ''}`,
    `Wants: ${npc.want}. Fears: ${npc.fear}.`,
    `Toward the player: ${TRUST_WORDS[clamp(s.trust + 3, 0, 8)]}, and ${FEAR_WORDS[clamp(s.fear, 0, 5)]}.`,
    s.memory.length ? `Remembers: ${s.memory.join('; ')}.` : 'Has no history with the player yet.',
    `Where: ${ctx.seed.regions.find((r) => r.id === after.location)?.name ?? after.location}. Day ${after.clock.day}.`,
    `The player: ${label}`,
    `Outcome: ${OUTCOME_GUIDE[outcome.kind]}`,
    factLines.length ? `Facts you may use:\n${factLines.join('\n')}` : 'Facts you may use: none.',
    outcome.offerFactId ? `OFFER (${outcome.offerFactId}), share only with a reveal proposal: ${factText(outcome.offerFactId)}` : '',
    `Fallback example: ${fallbackLine(ctx, after, req, outcome, table)}`,
  ]
    .filter(Boolean)
    .join('\n');

  return { system, user, allowedFactIds: allowed, offerFactId: outcome.offerFactId };
}

export function fallbackLine(ctx: EngineContext, state: WorldState, req: TalkRequest, outcome: TalkOutcome, table = loadDialogue(ctx.seed.genre)): string {
  const npc = ctx.seed.npcs.find((n) => n.id === req.npcId)!;
  const options = table.lines[outcome.kind];
  const line = new Rng(`${state.seedCode}/line/${npc.id}/${outcome.kind}/${state.clock.tick}`).pick(options);
  const fact = outcome.revealFactId ? ctx.seed.facts.find((f) => f.id === outcome.revealFactId)!.text : '';
  const sentence = fact ? fact.charAt(0).toUpperCase() + fact.slice(1) : '';
  return line.replace(/\{(\w+)\}/g, (w, k: string) => ({ name: npc.name, fact: sentence })[k] ?? w);
}

export interface ProposalReview {
  accepted: Proposal[];
  rejected: { proposal: Proposal; why: string }[];
}

/** Code's verdict on what the AI asked for. */
export function reviewProposals(
  ctx: EngineContext,
  state: WorldState,
  req: TalkRequest,
  outcome: TalkOutcome,
  proposals: Proposal[],
): ProposalReview {
  const review: ProposalReview = { accepted: [], rejected: [] };
  let trustUsed = false;
  let revealUsed = false;
  const nudgeKey = `talk-nudge:${req.npcId}:${state.clock.day}`;
  for (const p of proposals) {
    if (p.kind === 'trust') {
      if (Math.abs(p.delta) !== 1) review.rejected.push({ proposal: p, why: 'trust may only move by 1' });
      else if (trustUsed || state.flags.includes(nudgeKey)) review.rejected.push({ proposal: p, why: 'one trust change per NPC per day' });
      else if (outcome.kind === 'already') review.rejected.push({ proposal: p, why: 'repeated question' });
      else if (p.delta > 0 && (req.choice === 'threaten' || outcome.kind === 'refuse')) review.rejected.push({ proposal: p, why: 'does not fit the outcome' });
      else {
        trustUsed = true;
        review.accepted.push(p);
      }
    } else {
      if (revealUsed) review.rejected.push({ proposal: p, why: 'one reveal per exchange' });
      else if (p.factId !== outcome.offerFactId) review.rejected.push({ proposal: p, why: 'not a fact this NPC may share now' });
      else {
        revealUsed = true;
        review.accepted.push(p);
      }
    }
  }
  return review;
}

export interface TalkResult {
  state: WorldState;
  ticks: StoryTick[];
  outcome: TalkOutcome;
  line: string;
  /** Why the AI's line was not used, if it was not. */
  fallbackReason: string | null;
  review: ProposalReview;
  prompt: DialoguePrompt;
}

/**
 * One full exchange: code decides, the writer (AI) phrases, code reviews.
 * Without a writer, or when the writer fails, a pre-written line is used.
 */
export async function talk(ctx: EngineContext, prev: WorldState, req: TalkRequest, writer?: DialogueWriter): Promise<TalkResult> {
  const { state, outcome, ticks } = resolveTalk(ctx, prev, req);
  const prompt = buildDialoguePrompt(ctx, state, req, outcome);
  const npc = ctx.seed.npcs.find((n) => n.id === req.npcId)!;
  let line = fallbackLine(ctx, state, req, outcome);
  let fallbackReason: string | null = writer ? null : 'no writer';
  let review: ProposalReview = { accepted: [], rejected: [] };

  if (writer) {
    try {
      const raw = await writer(prompt);
      const parsed = ReplySchema.parse(JSON.parse(extractJson(raw)));
      const candidate = parsed.line.trim();
      const problems = checkLine(ctx, state, prompt, candidate);
      review = reviewProposals(ctx, state, req, outcome, parsed.proposals);
      // A line that speaks the offered fact counts as sharing it.
      const offerSpoken = outcome.offerFactId !== null && findLeaks(candidate, [factOf(ctx, outcome.offerFactId)], publicTextOf(ctx, state, prompt.allowedFactIds.filter((id) => id !== outcome.offerFactId))).length > 0;
      if (problems.length) {
        fallbackReason = problems.join('; ');
        // A rejected line takes its reveal with it; trust changes still stand.
        review.rejected.push(...review.accepted.filter((p) => p.kind === 'reveal').map((p) => ({ proposal: p, why: 'line rejected' })));
        review.accepted = review.accepted.filter((p) => p.kind !== 'reveal');
      } else {
        line = candidate;
        if (offerSpoken && !review.accepted.some((p) => p.kind === 'reveal')) {
          review.accepted.push({ kind: 'reveal', factId: outcome.offerFactId! });
        }
      }
    } catch (err) {
      fallbackReason = `writer failed: ${(err as Error).message.slice(0, 120)}`;
    }
  }

  for (const p of review.accepted) {
    if (p.kind === 'trust') {
      const s = state.npcs[req.npcId]!;
      s.trust = clamp(s.trust + p.delta, -3, 5);
      state.flags.push(`talk-nudge:${req.npcId}:${state.clock.day}`);
    } else {
      learnFact(ctx, state, p.factId, npc.name);
      rememberForNpc(state, npc.id, `Day ${state.clock.day}: told you something they knew`);
    }
  }
  addJournal(state, 'story', line);
  return { state, ticks, outcome, line, fallbackReason, review, prompt };
}

function factOf(ctx: EngineContext, id: string): Fact {
  return ctx.seed.facts.find((f) => f.id === id)!;
}

/** Problems that stop an AI line from being used. */
export function checkLine(ctx: EngineContext, state: WorldState, prompt: DialoguePrompt, line: string): string[] {
  const problems: string[] = [];
  if (line.length > MAX_LINE_LENGTH) problems.push('line too long');
  const banned = ctx.pack.meta.tone.banned.find((w) => new RegExp(`\\b${w}\\b`, 'i').test(line));
  if (banned) problems.push(`tone: "${banned}"`);
  const forbidden = ctx.seed.facts.filter((f) => !prompt.allowedFactIds.includes(f.id));
  const leaked = findLeaks(line, forbidden, publicTextOf(ctx, state, prompt.allowedFactIds));
  if (leaked.length) problems.push(`hints at facts it may not know: ${leaked.join(', ')}`);
  return problems;
}

/** Models often wrap JSON in prose or code fences; take the outermost object. */
export function extractJson(raw: string): string {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in reply');
  return raw.slice(start, end + 1);
}
