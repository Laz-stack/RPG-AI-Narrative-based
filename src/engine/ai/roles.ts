/**
 * What the AI does in a Run, each with code checks and a fallback:
 *   - Director: picks from the candidate Events only (rules pick on failure).
 *   - NPC lines: phrases a dialogue outcome code already decided.
 *   - Seed flavor: an opening narration and a line per Region, written from
 *     public details only (template text on failure).
 */
import { z } from 'zod';
import type { Candidate, Director, DirectorInput } from '../director/director.js';
import { MAX_EVENTS_PER_TICK, moods } from '../director/director.js';
import type { DialogueWriter } from '../dialogue/dialogue.js';
import { ReplySchema } from '../dialogue/dialogue.js';
import { findLeaks, publicTextOf } from '../dialogue/leaks.js';
import type { EngineContext } from '../world/actions.js';
import { computeMetrics } from '../world/conditions.js';
import { startRun } from '../world/state.js';
import { AiCallError, structured, type ChatClient, type ChatRequest, type ChatResponse } from './client.js';

// ---------------------------------------------------------------------------
// Usage log

export interface AiCallRecord {
  purpose: string;
  ok: boolean;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  error?: string;
}

export interface AiOutcomeRecord {
  purpose: string;
  /** 1 = valid first time, 2 = valid after the retry, 0 = fell back. */
  attempts: number;
  problem?: string;
}

/** Collects every call and every structured outcome, for the harness and debugging. */
export class AiLog {
  calls: AiCallRecord[] = [];
  outcomes: AiOutcomeRecord[] = [];
  samples: { purpose: string; prompt: string; reply: string }[] = [];
  keepSamples = 0;

  wrap(client: ChatClient): ChatClient {
    const log = this;
    return {
      name: client.name,
      async complete(req: ChatRequest, extra) {
        try {
          const res: ChatResponse = await client.complete(req, extra);
          log.calls.push({ purpose: req.purpose ?? '?', ok: true, latencyMs: res.latencyMs, promptTokens: res.promptTokens, completionTokens: res.completionTokens });
          if (log.samples.filter((s) => s.purpose === req.purpose).length < log.keepSamples) {
            log.samples.push({ purpose: req.purpose ?? '?', prompt: req.user, reply: res.text });
          }
          return res;
        } catch (err) {
          log.calls.push({ purpose: req.purpose ?? '?', ok: false, latencyMs: 0, promptTokens: 0, completionTokens: 0, error: (err as Error).message });
          throw err;
        }
      },
    };
  }
}

async function tracked<T>(log: AiLog | undefined, purpose: string, run: () => Promise<{ value: T; attempts: number }>): Promise<T> {
  try {
    const r = await run();
    log?.outcomes.push({ purpose, attempts: r.attempts });
    return r.value;
  } catch (err) {
    log?.outcomes.push({ purpose, attempts: 0, problem: (err as Error).message.slice(0, 200) });
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Director

const DirectorReplySchema = z.object({
  picks: z.array(z.object({ eventId: z.string(), reason: z.string().max(200).optional() })).max(MAX_EVENTS_PER_TICK),
});

export function directorPrompt(input: DirectorInput, candidates: Candidate[]): ChatRequest {
  const { ctx, state } = input;
  const m = computeMetrics(ctx.seed, state);
  const context = {
    story: { objective: ctx.seed.finale.title, beatsDone: m.beatsDone, beatsTotal: m.beatsTotal, minutes: Math.round(m.minutes), targetMinutes: 38 },
    pressure: { now: state.pressure, max: 10 },
    fights: { done: m.fights, target: '8 to 10', deficit: Math.round(m.fightDeficit * 10) / 10 },
    party: { size: m.partySize, hp: Math.round(m.partyHp * 100) + '%' },
    moods: moods(input),
    justHappened: input.ticks.map((t) => t.kind + (t.subject ? ` (${t.subject})` : '')),
    recentEvents: state.director.history.slice(-4).map((h) => h.eventId),
    candidates: candidates.map((c) => ({ id: c.event.id, kind: c.event.kind, major: c.event.major, mandatory: !!c.event.mandatory, weight: Math.round(c.weight * 100) / 100, why: c.reason })),
  };
  return {
    purpose: 'director',
    system: [
      `You are the Live Director of "${ctx.pack.meta.name}", a ${ctx.seed.genre.replace('-', ' ')} RPG. You pace the story; code runs the rules.`,
      `Pick 0 to ${MAX_EVENTS_PER_TICK} Events from the candidates, by id. Never invent an Event. At most one may be major.`,
      'Always include mandatory candidates. Favor fights when the fight deficit is positive, relief when the party is struggling, and story when the player is stalling.',
      'Reply with JSON only: {"picks": [{"eventId": string, "reason": string}]}.',
    ].join('\n'),
    user: `CONTEXT_JSON:\n${JSON.stringify(context)}`,
    maxTokens: 200,
    temperature: 0.4,
  };
}

/** A Director that asks the model; on any failure the Run falls back to the rule Director. */
export function aiDirector(client: ChatClient, log?: AiLog): Director {
  return {
    name: `ai:${client.name}`,
    async decide(input, candidates) {
      const ids = new Set(candidates.map((c) => c.event.id));
      const majors = new Set(candidates.filter((c) => c.event.major).map((c) => c.event.id));
      const mandatory = candidates.filter((c) => c.event.mandatory).map((c) => c.event.id);
      return tracked(log, 'director', () =>
        structured(log ? log.wrap(client) : client, directorPrompt(input, candidates), DirectorReplySchema, (v) => {
          const problems: string[] = [];
          for (const p of v.picks) if (!ids.has(p.eventId)) problems.push(`"${p.eventId}" is not a candidate`);
          if (v.picks.filter((p) => majors.has(p.eventId)).length > 1) problems.push('more than one major Event');
          for (const id of mandatory) if (!v.picks.some((p) => p.eventId === id)) problems.push(`mandatory "${id}" missing`);
          return problems;
        }),
      );
    },
  };
}

// ---------------------------------------------------------------------------
// NPC lines

/** A dialogue writer backed by the model: schema-checked with one retry. talk() does the rest. */
export function aiDialogueWriter(client: ChatClient, log?: AiLog): DialogueWriter {
  return async (prompt) => {
    const value = await tracked(log, 'dialogue', () =>
      structured(log ? log.wrap(client) : client, { purpose: 'dialogue', system: prompt.system, user: prompt.user, maxTokens: 220, temperature: 0.9 }, ReplySchema, (v) =>
        v.line.length > 400 ? ['line longer than 400 characters'] : [],
      ),
    );
    return JSON.stringify(value);
  };
}

// ---------------------------------------------------------------------------
// Seed flavor

export interface SeedFlavor {
  intro: string;
  regions: Record<string, string>;
}

export interface FlavorResult {
  flavor: SeedFlavor;
  /** Which parts used template text instead of the model's. */
  fallbacks: string[];
}

const FlavorReplySchema = z.object({
  intro: z.string().min(1),
  regions: z.record(z.string(), z.string().min(1)),
});

export const MAX_INTRO_LENGTH = 700;
export const MAX_REGION_LINE_LENGTH = 240;

export function templateFlavor(ctx: EngineContext): SeedFlavor {
  return {
    intro: `${ctx.seed.finale.title}. ${ctx.seed.finale.brief}`,
    regions: Object.fromEntries(ctx.seed.regions.map((r) => [r.id, r.description])),
  };
}

export function flavorPrompt(ctx: EngineContext): ChatRequest {
  const player = ctx.pack.classes.find((c) => c.id === ctx.seed.playerClassId);
  const context = {
    objective: ctx.seed.finale.title,
    brief: ctx.seed.finale.brief,
    threat: ctx.pack.meta.displayNames.threat,
    playerClass: player?.name,
    regions: ctx.seed.regions.map((r) => ({ id: r.id, name: r.name, kind: r.kind, description: r.description })),
    factions: ctx.seed.factions.map((f) => ({ name: f.name, want: f.want })),
  };
  return {
    purpose: 'flavor',
    system: [
      `You write atmosphere for "${ctx.pack.meta.name}", a ${ctx.seed.genre.replace('-', ' ')} RPG. Plain, grounded English; no modern words.`,
      `Write an opening narration (at most ${MAX_INTRO_LENGTH} characters) and one line per Region (at most ${MAX_REGION_LINE_LENGTH} characters).`,
      'Use only the details given. Do not invent plot, secrets, culprits or names.',
      'Reply with JSON only: {"intro": string, "regions": {"<region id>": string}}.',
    ].join('\n'),
    user: `CONTEXT_JSON:\n${JSON.stringify(context)}`,
    maxTokens: 600,
    temperature: 0.9,
  };
}

/** Problems with one piece of flavor text: length, tone, and hints at hidden facts. */
export function flavorProblems(ctx: EngineContext, text: string, maxLength: number): string[] {
  const problems: string[] = [];
  if (text.length > maxLength) problems.push(`longer than ${maxLength}`);
  const banned = ctx.pack.meta.tone.banned.find((w) => new RegExp(`\\b${w}\\b`, 'i').test(text));
  if (banned) problems.push(`tone: "${banned}"`);
  const state = startRun(ctx.seed, { hp: 1, resource: 1 });
  const leaks = findLeaks(text, ctx.seed.facts, publicTextOf(ctx, state, []));
  if (leaks.length) problems.push(`hints at hidden facts: ${leaks.join(', ')}`);
  return problems;
}

/** Writes the seed's flavor text. Never throws: bad or missing parts use the template. */
export async function writeSeedFlavor(ctx: EngineContext, client: ChatClient | null, log?: AiLog): Promise<FlavorResult> {
  const template = templateFlavor(ctx);
  if (!client) return { flavor: template, fallbacks: ['all'] };
  let reply: z.infer<typeof FlavorReplySchema>;
  try {
    reply = await tracked(log, 'flavor', () =>
      structured(log ? log.wrap(client) : client, flavorPrompt(ctx), FlavorReplySchema, (v) => {
        const missing = ctx.seed.regions.filter((r) => !v.regions[r.id]).map((r) => r.id);
        return missing.length ? [`missing regions: ${missing.join(', ')}`] : [];
      }),
    );
  } catch (err) {
    if (!(err instanceof AiCallError)) throw err;
    return { flavor: template, fallbacks: ['all'] };
  }
  const fallbacks: string[] = [];
  const intro = flavorProblems(ctx, reply.intro, MAX_INTRO_LENGTH).length ? (fallbacks.push('intro'), template.intro) : reply.intro.trim();
  const regions: Record<string, string> = {};
  for (const r of ctx.seed.regions) {
    const line = reply.regions[r.id]!;
    if (flavorProblems(ctx, line, MAX_REGION_LINE_LENGTH).length) {
      fallbacks.push(r.id);
      regions[r.id] = template.regions[r.id]!;
    } else regions[r.id] = line.trim();
  }
  return { flavor: { intro, regions }, fallbacks };
}
