import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AiCallError, extractJson, OpenAiCompatibleClient, structured, type ChatClient, type ChatRequest } from '../src/engine/ai/client.js';
import { FakeChatClient } from '../src/engine/ai/fake.js';
import { aiDialogueWriter, aiDirector, AiLog, templateFlavor, writeSeedFlavor } from '../src/engine/ai/roles.js';
import { clientFor, DEFAULT_AI_SETTINGS, MissingKeyError, roleClient } from '../src/engine/ai/settings.js';
import { talk, talkableNpcs, talkOptions } from '../src/engine/dialogue/dialogue.js';
import { Rng } from '../src/engine/rng.js';
import { randomSeedCode } from '../src/engine/seedCode.js';
import { makeContext, newRun, simulateRun } from '../src/sim/runner.js';
import { settleFinaleForBot } from '../src/sim/resolvers.js';

const CODES = Array.from({ length: 6 }, (_, i) => randomSeedCode('dark-fantasy', new Rng(`ai-test-${i}`)));
const REQ: ChatRequest = { system: 'sys', user: 'hello', purpose: 'test' };

/** A client that replays scripted replies (strings, or errors to throw). */
function scripted(replies: (string | Error)[]): ChatClient & { seen: unknown[] } {
  const seen: unknown[] = [];
  return {
    name: 'scripted',
    seen,
    async complete(req, extra) {
      seen.push({ req, extra });
      const next = replies.shift();
      if (next === undefined) throw new Error('script ran out');
      if (next instanceof Error) throw next;
      return { text: next, promptTokens: 10, completionTokens: 5, latencyMs: 1 };
    },
  };
}

describe('OpenAI-compatible client', () => {
  it('posts a chat-completions request and reads the reply and usage', async () => {
    let call: { url: string; init: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      call = { url, init };
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 12, completion_tokens: 3 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new OpenAiCompatibleClient({ baseUrl: 'https://api.example.com/v1/', model: 'm-1', apiKey: 'test-key', fetchImpl });
    const res = await client.complete({ ...REQ, json: true });
    expect(res).toMatchObject({ text: '{"ok":true}', promptTokens: 12, completionTokens: 3 });
    expect(call!.url).toBe('https://api.example.com/v1/chat/completions');
    expect((call!.init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
    const body = JSON.parse(call!.init.body as string);
    expect(body).toMatchObject({ model: 'm-1', response_format: { type: 'json_object' } });
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(['system', 'user']);
    expect(client.name).toBe('api.example.com/m-1');
  });

  it('sends the bad reply back with the problem on a retry', async () => {
    let body: { messages: { role: string; content: string }[] } | null = null;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }));
    }) as unknown as typeof fetch;
    const client = new OpenAiCompatibleClient({ baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'k', fetchImpl, jsonMode: false });
    const res = await client.complete(REQ, { previous: { reply: 'nope', problem: 'not JSON' } });
    expect(body!.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(body!.messages[3]!.content).toContain('not JSON');
    expect(res.promptTokens).toBeGreaterThan(0); // estimated when usage is missing
  });

  it('throws on HTTP errors and timeouts', async () => {
    const failing = (async () => new Response('overloaded', { status: 503 })) as unknown as typeof fetch;
    await expect(new OpenAiCompatibleClient({ baseUrl: 'https://a.example/v1', model: 'm', apiKey: 'k', fetchImpl: failing }).complete(REQ)).rejects.toThrow(/HTTP 503/);
    const hanging = ((_u: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))) as unknown as typeof fetch;
    await expect(new OpenAiCompatibleClient({ baseUrl: 'https://a.example/v1', model: 'm', apiKey: 'k', fetchImpl: hanging, timeoutMs: 20 }).complete(REQ)).rejects.toThrow(/timed out/);
  });
});

describe('structured calls', () => {
  const Schema = z.object({ n: z.number() });

  it('accepts a valid reply, even wrapped in prose', async () => {
    const r = await structured(scripted(['Here you go: {"n": 3} Hope that helps.']), REQ, Schema);
    expect(r).toMatchObject({ value: { n: 3 }, attempts: 1 });
    expect(extractJson('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it('retries once with the problem, then succeeds', async () => {
    const client = scripted(['{"n": "three"}', '{"n": 3}']);
    const r = await structured(client, REQ, Schema);
    expect(r.attempts).toBe(2);
    expect(JSON.stringify(client.seen[1])).toContain('wrong shape');
  });

  it('runs the extra check, and gives up after the retry', async () => {
    const check = (v: { n: number }) => (v.n > 5 ? ['too big'] : []);
    await expect(structured(scripted(['{"n": 9}', '{"n": 8}']), REQ, Schema, check)).rejects.toBeInstanceOf(AiCallError);
    await expect(structured(scripted([new Error('timed out'), 'not json at all']), REQ, Schema)).rejects.toThrow(/no JSON/);
    expect((await structured(scripted([new Error('HTTP 503'), '{"n": 1}']), REQ, Schema)).attempts).toBe(2);
  });
});

describe('settings', () => {
  it('runs on the fake model with no settings file', () => {
    expect(roleClient(DEFAULT_AI_SETTINGS, 'director')!.name).toBe('fake/good');
  });

  it('refuses a real model without its key, before any call', () => {
    const config = { name: 'x', provider: 'openai-compatible' as const, baseUrl: 'https://api.example.com/v1', model: 'm', keyEnv: 'X_KEY', timeoutMs: 1000, jsonMode: true };
    expect(() => clientFor(config, {})).toThrow(MissingKeyError);
    expect(clientFor(config, { X_KEY: 'k' }).name).toBe('api.example.com/m');
  });
});

describe('AI roles on the fake model', () => {
  it('plays a full Run with the AI Director, reproducibly', async () => {
    for (const code of CODES.slice(0, 3)) {
      const play = async () => {
        const log = new AiLog();
        const run = await simulateRun(makeContext(code), 'diplomat', {
          director: aiDirector(new FakeChatClient('good', { seed: code }), log),
          settleFinale: settleFinaleForBot('diplomat'),
        });
        return { run, log };
      };
      const a = await play();
      const b = await play();
      expect(a.run.outcome).toBe('ended');
      expect(a.run.events).toEqual(b.run.events);
      expect(a.log.outcomes.length).toBeGreaterThan(5);
      expect(a.log.outcomes.every((o) => o.attempts > 0)).toBe(true);
    }
  });

  it('falls back to the rule Director when the model keeps inventing Events', async () => {
    const log = new AiLog();
    const alwaysBad: ChatClient = { name: 'bad', complete: async () => ({ text: '{"picks":[{"eventId":"dragon-attack"}]}', promptTokens: 1, completionTokens: 1, latencyMs: 1 }) };
    const run = await simulateRun(makeContext(CODES[0]!), 'fighter', { director: aiDirector(alwaysBad, log) });
    expect(['ended', 'finale']).toContain(run.outcome);
    expect(log.outcomes.length).toBeGreaterThan(0);
    expect(log.outcomes.every((o) => o.attempts === 0 && /not a candidate/.test(o.problem!))).toBe(true);
    expect(run.events).not.toContain('dragon-attack');
  });

  it('writes NPC lines through the known-facts checks, even on a sloppy model', async () => {
    const ctx = makeContext(CODES[1]!);
    let state = newRun(ctx);
    state.encounters = [];
    for (const n of Object.values(state.npcs)) n.trust = 2;
    const writer = aiDialogueWriter(new FakeChatClient('sloppy', { seed: 'npc' }));
    let aiLines = 0;
    for (let i = 0; i < 12; i++) {
      const npc = talkableNpcs(ctx, state)[i % talkableNpcs(ctx, state).length]!;
      const option = talkOptions(ctx, state, npc.id)[i % 5]!;
      const r = await talk(ctx, state, option.request, writer);
      state = r.state;
      if (!r.fallbackReason) aiLines++;
      for (const id of state.knownFacts) expect(['truth', 'twist']).not.toContain(ctx.seed.facts.find((f) => f.id === id)!.kind);
    }
    expect(aiLines).toBeGreaterThan(6);
  });

  it('writes seed flavor, and keeps the template wherever the model slips', async () => {
    for (const code of CODES) {
      const ctx = makeContext(code);
      const good = await writeSeedFlavor(ctx, new FakeChatClient('good', { seed: code }));
      expect(Object.keys(good.flavor.regions).sort()).toEqual(ctx.seed.regions.map((r) => r.id).sort());
      expect(good.flavor.intro.length).toBeGreaterThan(20);
    }
    const ctx = makeContext(CODES[2]!);
    const truth = ctx.seed.facts.find((f) => f.id === ctx.seed.truth.revealFactId)!.text;
    const regions = Object.fromEntries(ctx.seed.regions.map((r, i) => [r.id, i === 0 ? `Everyone here knows: ${truth}` : `Fog over ${r.name}.`]));
    const leaky = scripted([JSON.stringify({ intro: 'That is awesome.', regions })]);
    const r = await writeSeedFlavor(ctx, leaky);
    expect(r.fallbacks).toEqual(['intro', ctx.seed.regions[0]!.id]);
    expect(r.flavor.intro).toBe(templateFlavor(ctx).intro);
    expect(r.flavor.regions[ctx.seed.regions[1]!.id]).toBe(`Fog over ${ctx.seed.regions[1]!.name}.`);
    expect((await writeSeedFlavor(ctx, scripted(['no', 'still no']))).fallbacks).toEqual(['all']);
    expect((await writeSeedFlavor(ctx, null)).flavor).toEqual(templateFlavor(ctx));
  });
});
