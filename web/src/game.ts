/**
 * The web client's game controller: one Run, its saves, and the AI wiring.
 * Every rule lives in src/engine; this file only calls it and remembers.
 */
import { OpenAiCompatibleClient, type ChatClient } from '../../src/engine/ai/client.js';
import { aiDialogueWriter, aiDirector, writeSeedFlavor, type SeedFlavor } from '../../src/engine/ai/roles.js';
import { ruleDirector, type Director } from '../../src/engine/director/director.js';
import { talk, type TalkRequest, type TalkResult } from '../../src/engine/dialogue/dialogue.js';
import { Rng } from '../../src/engine/rng.js';
import { isSeedCode, randomSeedCode } from '../../src/engine/seedCode.js';
import type { Action, EngineContext, FightResult } from '../../src/engine/world/actions.js';
import { WORLD_STATE_VERSION, type WorldState } from '../../src/engine/world/state.js';
import { step } from '../../src/engine/world/step.js';
import { makeContext, newRun } from '../../src/sim/runner.js';

const SAVE_KEY = 'hollowtide.save.v1';
const SETTINGS_KEY = 'hollowtide.settings.v1';

export interface AiSettingsLocal {
  baseUrl: string;
  model: string;
  apiKey: string;
  jsonMode: boolean;
  useForDirector: boolean;
  useForDialogue: boolean;
  useForFlavor: boolean;
}

export interface Settings {
  ai: AiSettingsLocal;
  /** Wider dodge and parry windows. */
  assist: boolean;
  /** Walk a 3D village, or read the classic window of panes. */
  view: 'roam' | 'classic';
}

export const DEFAULT_SETTINGS: Settings = {
  ai: { baseUrl: '', model: '', apiKey: '', jsonMode: true, useForDirector: true, useForDialogue: true, useForFlavor: true },
  assist: false,
  view: 'roam',
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...structuredClone(DEFAULT_SETTINGS), ...parsed, ai: { ...DEFAULT_SETTINGS.ai, ...(parsed.ai ?? {}) } };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

/** A client for the player's own model, or null when none is set up. */
export function aiClient(s: Settings): ChatClient | null {
  const { baseUrl, model, apiKey, jsonMode } = s.ai;
  if (!baseUrl || !model || !apiKey) return null;
  try {
    return new OpenAiCompatibleClient({ baseUrl, model, apiKey, jsonMode, timeoutMs: 15_000 });
  } catch {
    return null;
  }
}

/** One small call to check the key, address and model work from this browser. */
export async function testConnection(s: Settings): Promise<string> {
  const client = aiClient(s);
  if (!client) return 'Fill in the address, model and key first.';
  try {
    const res = await client.complete({ system: 'Reply with JSON only.', user: 'Reply with {"ok": true}.', json: true, maxTokens: 20, purpose: 'test' });
    return `Connected: ${client.name} answered in ${res.latencyMs} ms.`;
  } catch (err) {
    const msg = (err as Error).message;
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
      return 'No answer. Either the address is wrong, or this provider does not accept requests from web pages. The game still plays without it.';
    }
    return `It answered with an error: ${msg}`;
  }
}

interface SaveFile {
  version: typeof WORLD_STATE_VERSION;
  seedCode: string;
  state: WorldState;
  flavor: SeedFlavor;
  savedAt: number;
}

export function hasSave(): { seedCode: string; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SaveFile;
    if (s.version !== WORLD_STATE_VERSION || !isSeedCode(s.seedCode)) return null;
    return { seedCode: s.seedCode, savedAt: s.savedAt };
  } catch {
    return null;
  }
}

export function clearSave(): void {
  localStorage.removeItem(SAVE_KEY);
}

export class Game {
  private constructor(
    readonly ctx: EngineContext,
    public state: WorldState,
    readonly flavor: SeedFlavor,
    private settings: Settings,
  ) {}

  static async start(seedCode: string | null, settings: Settings): Promise<Game> {
    const typed = seedCode?.trim().toUpperCase() ?? '';
    const code = typed && isSeedCode(typed) ? typed : randomSeedCode('dark-fantasy', new Rng(`web/${Date.now()}/${Math.random()}`));
    const ctx = makeContext(code);
    const client = settings.ai.useForFlavor ? aiClient(settings) : null;
    const { flavor } = await writeSeedFlavor(ctx, client);
    const state = newRun(ctx);
    // The opening narration replaces the plain objective line.
    if (state.journal[0]) state.journal[0].text = flavor.intro;
    const game = new Game(ctx, state, flavor, settings);
    game.save();
    return game;
  }

  static resume(settings: Settings): Game | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw) as SaveFile;
      if (s.version !== WORLD_STATE_VERSION) return null;
      return new Game(makeContext(s.seedCode), s.state, s.flavor, settings);
    } catch {
      return null;
    }
  }

  get seedCode(): string {
    return this.ctx.seed.seedCode;
  }

  updateSettings(s: Settings): void {
    this.settings = s;
  }

  private director(): Director {
    const client = this.settings.ai.useForDirector ? aiClient(this.settings) : null;
    return client ? aiDirector(client) : ruleDirector;
  }

  save(): void {
    const file: SaveFile = { version: WORLD_STATE_VERSION, seedCode: this.seedCode, state: this.state, flavor: this.flavor, savedAt: Date.now() };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(file));
    } catch {
      // Storage full or blocked: the Run still plays, it just will not resume.
    }
  }

  /** Takes an action and lets the Director answer; returns the journal entries it added. */
  async act(action: Action): Promise<number> {
    const before = this.state.journal.length;
    const r = await step(this.ctx, this.state, action, this.director());
    this.state = r.state;
    this.save();
    return this.state.journal.length - before;
  }

  async finishFight(result: FightResult): Promise<number> {
    return this.act({ type: 'resolve-fight', result });
  }

  async talk(req: TalkRequest): Promise<TalkResult> {
    const client = this.settings.ai.useForDialogue ? aiClient(this.settings) : null;
    const r = await talk(this.ctx, this.state, req, client ? aiDialogueWriter(client) : undefined);
    this.state = r.state;
    this.save();
    return r;
  }
}
