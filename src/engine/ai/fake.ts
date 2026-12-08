/**
 * A fake model for tests and the harness: no network, no key, deterministic.
 * It reads the same prompts a real model gets and answers in the requested
 * format. Profiles add the mistakes real models make, so retries and
 * fallbacks get exercised.
 */
import { Rng } from '../rng.js';
import { estimateTokens, type ChatClient, type ChatRequest, type ChatResponse } from './client.js';

export interface FakeProfile {
  /** Reported latency range in ms (simulated, not slept, unless sleep is set). */
  latency: [number, number];
  /** Chance a reply is wrapped in prose or a code fence (still recoverable). */
  wrapped: number;
  /** Chance a reply is not JSON at all. */
  malformed: number;
  /** Chance the reply has the wrong shape or breaks a rule (unknown Event id, missing field, too long). */
  invalid: number;
  /** Chance the call fails outright (timeout, HTTP 5xx). */
  fails: number;
  /** Chance a dialogue line hints at something it should not (to test the leak filter). */
  leaky: number;
}

export const FAKE_PROFILES: Record<string, FakeProfile> = {
  good: { latency: [350, 900], wrapped: 0.02, malformed: 0, invalid: 0.01, fails: 0, leaky: 0 },
  sloppy: { latency: [500, 1600], wrapped: 0.2, malformed: 0.08, invalid: 0.1, fails: 0.02, leaky: 0.05 },
  slow: { latency: [2000, 7000], wrapped: 0.05, malformed: 0.02, invalid: 0.03, fails: 0.08, leaky: 0 },
};

export class FakeChatClient implements ChatClient {
  readonly name: string;
  private calls = 0;
  constructor(
    readonly profileName: keyof typeof FAKE_PROFILES | string = 'good',
    private readonly opts: { seed?: string; sleep?: boolean; profile?: FakeProfile } = {},
  ) {
    this.name = `fake/${profileName}`;
  }

  private get profile(): FakeProfile {
    return this.opts.profile ?? FAKE_PROFILES[this.profileName] ?? FAKE_PROFILES.good!;
  }

  async complete(req: ChatRequest, extra?: { previous?: { reply: string; problem: string } }): Promise<ChatResponse> {
    this.calls++;
    const rng = new Rng(`${this.opts.seed ?? 'fake'}/${this.profileName}/${this.calls}/${req.user.length}`);
    const p = this.profile;
    const latencyMs = Math.round(p.latency[0] + rng.next() * (p.latency[1] - p.latency[0]));
    if (this.opts.sleep) await new Promise((r) => setTimeout(r, latencyMs));
    if (rng.chance(p.fails)) throw new Error(rng.chance(0.5) ? 'timed out after 20000 ms' : 'HTTP 503: upstream overloaded');

    // A retry is told what went wrong; the fake then behaves (mostly).
    const retrying = !!extra?.previous;
    let text: string;
    if (!retrying && rng.chance(p.malformed)) text = 'Certainly! Here is what happens next in the story.';
    else {
      const body = this.answer(req, rng, !retrying && rng.chance(p.invalid), rng.chance(p.leaky));
      text = !retrying && rng.chance(p.wrapped) ? '```json\n' + body + '\n```' : body;
    }
    return { text, promptTokens: estimateTokens(req.system + req.user), completionTokens: estimateTokens(text), latencyMs };
  }

  private answer(req: ChatRequest, rng: Rng, invalid: boolean, leaky: boolean): string {
    switch (req.purpose) {
      case 'director':
        return this.director(req, rng, invalid);
      case 'flavor':
        return this.flavor(req, rng, invalid);
      case 'dialogue':
        return this.dialogue(req, rng, invalid, leaky);
      default:
        return JSON.stringify({ text: 'The tide comes in.' });
    }
  }

  private director(req: ChatRequest, rng: Rng, invalid: boolean): string {
    const ctx = contextJson(req.user) as {
      moods: string[];
      fights: { deficit: number };
      candidates: { id: string; kind: string; major: boolean; mandatory: boolean; weight: number; why: string }[];
    };
    if (invalid) return JSON.stringify({ picks: [{ eventId: 'dragon-attack', reason: 'it would be exciting' }] });
    const picks: { eventId: string; reason: string }[] = ctx.candidates.filter((c) => c.mandatory).map((c) => ({ eventId: c.id, reason: 'required' }));
    const want = ctx.moods.includes('struggling') ? 'relief' : ctx.fights.deficit > 0.5 || ctx.moods.includes('needs-fights') ? 'combat' : ctx.moods.includes('stalling') ? 'story' : null;
    const pool = ctx.candidates.filter((c) => !c.mandatory).sort((a, b) => b.weight - a.weight + (a.kind === want ? -1 : 0) - (b.kind === want ? -1 : 0));
    let major = picks.some((p) => ctx.candidates.find((c) => c.id === p.eventId)?.major);
    for (const c of pool) {
      if (picks.length >= 2) break;
      if (c.major && major) continue;
      if (!c.major && picks.length && rng.chance(0.5)) continue;
      picks.push({ eventId: c.id, reason: want && c.kind === want ? `the player needs ${want}` : c.why });
      major ||= c.major;
    }
    return JSON.stringify({ picks });
  }

  private flavor(req: ChatRequest, rng: Rng, invalid: boolean): string {
    const ctx = contextJson(req.user) as { objective: string; brief: string; threat: string; regions: { id: string; name: string; description: string }[] };
    const openers = ['Salt hangs in the air', 'The bells have not rung in a week', 'Gulls circle and do not land', 'Rain needles the harbor wall'];
    const intro = `${rng.pick(openers)}. ${ctx.brief} They say ${ctx.threat} is rising again, and nobody on the coast sleeps well.`;
    const regions: Record<string, string> = {};
    for (const r of ctx.regions) regions[r.id] = `${r.name}: ${r.description.charAt(0).toLowerCase()}${r.description.slice(1)}`;
    if (invalid) delete regions[ctx.regions.at(-1)!.id];
    return JSON.stringify({ intro, regions });
  }

  private dialogue(req: ChatRequest, rng: Rng, invalid: boolean, leaky: boolean): string {
    const example = /Fallback example: (.*)$/m.exec(req.user)?.[1] ?? '"I have nothing to say."';
    const offer = /OFFER \(([\w-]+)\)/.exec(req.user)?.[1];
    const memory = /Remembers: (.*)\.$/m.exec(req.user)?.[1];
    const tails = ['', ' The wind picks up.', ' They look toward the sea.', ' A dog barks somewhere below.'];
    let line = example + rng.pick(tails);
    if (memory && rng.chance(0.3)) line = `${line} "I haven't forgotten, you know."`;
    if (leaky) line += ' "And the Regent knows more about the drowned ward-stone than anyone admits."';
    if (invalid) return JSON.stringify({ text: line });
    const proposals: unknown[] = [];
    if (offer && rng.chance(0.6)) proposals.push({ kind: 'reveal', factId: offer });
    if (/Outcome: The (appeal works|promise comforts)/.test(req.user) && rng.chance(0.3)) proposals.push({ kind: 'trust', delta: 1 });
    return JSON.stringify({ line, proposals });
  }
}

function contextJson(user: string): unknown {
  const at = user.indexOf('CONTEXT_JSON:');
  if (at < 0) throw new Error('fake model: no CONTEXT_JSON in prompt');
  return JSON.parse(user.slice(at + 'CONTEXT_JSON:'.length));
}
