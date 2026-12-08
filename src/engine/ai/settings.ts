/**
 * AI settings: which models exist and which one plays each role.
 *
 * Read from ai-settings.json in the project root (not committed; copy
 * ai-settings.example.json). API keys never live in the file: each model
 * names an environment variable that holds its key.
 */
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { OpenAiCompatibleClient, type ChatClient } from './client.js';
import { FAKE_PROFILES, FakeChatClient } from './fake.js';

export const ModelConfigSchema = z.discriminatedUnion('provider', [
  z.object({
    name: z.string().min(1),
    provider: z.literal('openai-compatible'),
    baseUrl: z.url(),
    model: z.string().min(1),
    /** Name of the environment variable holding the API key. */
    keyEnv: z.string().regex(/^[A-Z0-9_]+$/),
    timeoutMs: z.number().int().positive().default(20_000),
    jsonMode: z.boolean().default(true),
    note: z.string().optional(),
  }),
  z.object({
    name: z.string().min(1),
    provider: z.literal('fake'),
    profile: z.enum(Object.keys(FAKE_PROFILES) as [string, ...string[]]).default('good'),
    note: z.string().optional(),
  }),
]);
export type ModelConfig = z.infer<typeof ModelConfigSchema>;

export const AiSettingsSchema = z.object({
  models: z.array(ModelConfigSchema).min(1),
  /** Which model plays each role, by name. Use "none" for templates and rules only. */
  roles: z.object({ director: z.string(), dialogue: z.string(), flavor: z.string() }),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;

/** With no settings file the game runs on the fake model. */
export const DEFAULT_AI_SETTINGS: AiSettings = AiSettingsSchema.parse({
  models: [
    { name: 'fake-good', provider: 'fake', profile: 'good' },
    { name: 'fake-sloppy', provider: 'fake', profile: 'sloppy' },
    { name: 'fake-slow', provider: 'fake', profile: 'slow' },
  ],
  roles: { director: 'fake-good', dialogue: 'fake-good', flavor: 'fake-good' },
});

export function loadAiSettings(path = 'ai-settings.json'): AiSettings {
  if (!existsSync(path)) return DEFAULT_AI_SETTINGS;
  return AiSettingsSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

export class MissingKeyError extends Error {}

/** Builds the client for a model. Throws MissingKeyError if its key variable is not set. */
export function clientFor(config: ModelConfig, env: Record<string, string | undefined> = process.env, seed?: string): ChatClient {
  if (config.provider === 'fake') return new FakeChatClient(config.profile, seed ? { seed } : {});
  const apiKey = env[config.keyEnv];
  if (!apiKey) throw new MissingKeyError(`Model "${config.name}" needs its API key in the ${config.keyEnv} environment variable.`);
  return new OpenAiCompatibleClient({ baseUrl: config.baseUrl, model: config.model, apiKey, timeoutMs: config.timeoutMs, jsonMode: config.jsonMode });
}

export function roleClient(settings: AiSettings, role: keyof AiSettings['roles'], env = process.env): ChatClient | null {
  const name = settings.roles[role];
  if (name === 'none') return null;
  const config = settings.models.find((m) => m.name === name);
  if (!config) throw new Error(`ai-settings: role ${role} uses unknown model "${name}"`);
  return clientFor(config, env);
}
