/**
 * The AI adapter: one client for any provider that speaks the
 * OpenAI-style chat-completions format (DeepSeek, GLM, MiMo and others),
 * plus structured calls with schema validation and one retry.
 *
 * Nothing in the engine depends on the AI being there: every caller has a
 * rule-based or pre-written fallback for when a call fails.
 */
import { z } from 'zod';

export interface ChatRequest {
  system: string;
  user: string;
  /** Ask the provider for a JSON object reply, where it supports that. */
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  /** A short tag for logs and the harness ("director", "dialogue", "flavor"). */
  purpose?: string;
}

export interface ChatResponse {
  text: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

export interface ChatClient {
  /** "provider/model", for reports. */
  readonly name: string;
  complete(req: ChatRequest, extra?: { previous?: { reply: string; problem: string } }): Promise<ChatResponse>;
}

export class AiCallError extends Error {
  constructor(
    message: string,
    readonly attempts: number,
  ) {
    super(message);
    this.name = 'AiCallError';
  }
}

export interface OpenAiCompatibleOptions {
  baseUrl: string;
  model: string;
  /** Sent as "Authorization: Bearer <key>". */
  apiKey: string;
  timeoutMs?: number;
  temperature?: number;
  maxTokens?: number;
  /** Send response_format json_object. Turn off for providers that reject it. */
  jsonMode?: boolean;
  /** For tests: a fetch stand-in. */
  fetchImpl?: typeof fetch;
}

const CompletionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).partial().optional(),
});

export class OpenAiCompatibleClient implements ChatClient {
  readonly name: string;
  constructor(private readonly opts: OpenAiCompatibleOptions) {
    this.name = `${new URL(opts.baseUrl).hostname}/${opts.model}`;
  }

  async complete(req: ChatRequest, extra?: { previous?: { reply: string; problem: string } }): Promise<ChatResponse> {
    const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: req.system },
      { role: 'user', content: req.user },
    ];
    if (extra?.previous) {
      messages.push({ role: 'assistant', content: extra.previous.reply });
      messages.push({ role: 'user', content: `That reply was not usable: ${extra.previous.problem}. Reply again with the JSON object only.` });
    }
    const body: Record<string, unknown> = {
      model: this.opts.model,
      messages,
      temperature: req.temperature ?? this.opts.temperature ?? 0.8,
      max_tokens: req.maxTokens ?? this.opts.maxTokens ?? 400,
    };
    if (req.json && this.opts.jsonMode !== false) body.response_format = { type: 'json_object' };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? 20_000);
    const started = performance.now();
    try {
      const res = await (this.opts.fetchImpl ?? fetch)(`${this.opts.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.opts.apiKey}` },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = CompletionSchema.parse(await res.json());
      const text = data.choices[0]!.message.content ?? '';
      return {
        text,
        promptTokens: data.usage?.prompt_tokens ?? estimateTokens(req.system + req.user),
        completionTokens: data.usage?.completion_tokens ?? estimateTokens(text),
        latencyMs: Math.round(performance.now() - started),
      };
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw new Error(`timed out after ${this.opts.timeoutMs ?? 20_000} ms`);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Rough token count for providers that don't report usage (about 4 characters a token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Models often wrap JSON in prose or code fences; take the outermost object. */
export function extractJson(raw: string): string {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in reply');
  return raw.slice(start, end + 1);
}

export interface StructuredResult<T> {
  value: T;
  /** 1 if the first reply was valid, 2 if the retry was needed. */
  attempts: number;
  raw: string;
}

/**
 * Calls the model and validates its reply against a schema, plus any extra
 * check. On a bad reply it retries once, telling the model what was wrong.
 * Throws AiCallError when both attempts fail; callers then fall back.
 */
export async function structured<T>(
  client: ChatClient,
  req: ChatRequest,
  schema: z.ZodType<T>,
  check: (value: T) => string[] = () => [],
  retries = 1,
): Promise<StructuredResult<T>> {
  let previous: { reply: string; problem: string } | undefined;
  let lastProblem = '';
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    let raw = '';
    try {
      raw = (await client.complete({ ...req, json: true }, previous ? { previous } : undefined)).text;
    } catch (err) {
      // Transport failures (timeouts, HTTP errors) are retried the same way.
      lastProblem = `call failed: ${(err as Error).message}`;
      previous = undefined;
      continue;
    }
    try {
      const value = schema.parse(JSON.parse(extractJson(raw)));
      const problems = check(value);
      if (!problems.length) return { value, attempts: attempt, raw };
      lastProblem = problems.join('; ');
    } catch (err) {
      lastProblem = err instanceof z.ZodError ? `wrong shape: ${err.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}` : (err as Error).message;
    }
    previous = { reply: raw.slice(0, 2000), problem: lastProblem.slice(0, 300) };
  }
  throw new AiCallError(lastProblem, retries + 1);
}
