/**
 * Model comparison harness. Runs the same seeds through each model and
 * reports valid-JSON rate, retries, fallbacks, latency, tokens per Run and
 * sample lines to read.
 *
 *   npm run harness                         (fake models, 50 seeds)
 *   npm run harness -- --seeds 10
 *   npm run harness -- --models deepseek,glm   (real models from ai-settings.json; needs their keys)
 *
 * Each seed: seed flavor (1 call), a full bot Run with the AI Director, and a
 * handful of NPC exchanges. The report goes to stdout and reports/.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { aiDialogueWriter, aiDirector, AiLog, writeSeedFlavor } from '../src/engine/ai/roles.js';
import { clientFor, loadAiSettings, MissingKeyError, type ModelConfig } from '../src/engine/ai/settings.js';
import { talk, talkableNpcs, talkOptions, type ChoiceKind, type TalkResult } from '../src/engine/dialogue/dialogue.js';
import { Rng } from '../src/engine/rng.js';
import { randomSeedCode } from '../src/engine/seedCode.js';
import { makeContext, newRun, simulateRun } from '../src/sim/runner.js';
import { settleFinaleForBot } from '../src/sim/resolvers.js';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const seedCount = Number(opt('seeds') ?? 50);
const exchangesPerSeed = Number(opt('dialogue') ?? 6);
const settings = loadAiSettings(opt('settings') ?? 'ai-settings.json');
const wanted = opt('models')?.split(',') ?? settings.models.filter((m) => m.provider === 'fake').map((m) => m.name);

const seedRng = new Rng('model-harness');
const codes = Array.from({ length: seedCount }, () => randomSeedCode('dark-fantasy', seedRng));
const CHOICE_ORDER: ChoiceKind[] = ['ask-rumor', 'persuade', 'reassure', 'ask-about', 'threaten', 'ask-secret'];

interface ModelReport {
  name: string;
  client: string;
  skipped?: string;
  runs: number;
  runsEnded: number;
  calls: number;
  callFailures: number;
  firstTry: number;
  afterRetry: number;
  fellBack: number;
  byPurpose: Record<string, { n: number; firstTry: number; retry: number; fallback: number }>;
  latency: number[];
  tokensPerRun: number;
  dialogueLines: number;
  dialogueAiUsed: number;
  dialogueRejected: Record<string, number>;
  flavorFallbacks: number;
  samples: { seed: string; npc: string; player: string; line: string; source: string }[];
  introSample: string;
}

async function runModel(config: ModelConfig): Promise<ModelReport> {
  const report: ModelReport = {
    name: config.name,
    client: '',
    runs: 0,
    runsEnded: 0,
    calls: 0,
    callFailures: 0,
    firstTry: 0,
    afterRetry: 0,
    fellBack: 0,
    byPurpose: {},
    latency: [],
    tokensPerRun: 0,
    dialogueLines: 0,
    dialogueAiUsed: 0,
    dialogueRejected: {},
    flavorFallbacks: 0,
    samples: [],
    introSample: '',
  };
  let tokens = 0;
  for (const code of codes) {
    let client;
    try {
      client = clientFor(config, process.env, code);
    } catch (err) {
      if (err instanceof MissingKeyError) return { ...report, skipped: err.message };
      throw err;
    }
    report.client = client.name;
    const log = new AiLog();
    const ctx = makeContext(code);

    const flavor = await writeSeedFlavor(ctx, client, log);
    report.flavorFallbacks += flavor.fallbacks.length ? 1 : 0;
    if (!report.introSample) report.introSample = flavor.flavor.intro;

    const run = await simulateRun(ctx, 'diplomat', { director: aiDirector(client, log), settleFinale: settleFinaleForBot('diplomat') });
    report.runs++;
    if (run.outcome === 'ended') report.runsEnded++;

    // NPC exchanges in the hub, with trust spread out so every outcome shows up.
    let state = newRun(ctx);
    const trustRng = new Rng(`${code}/harness-trust`);
    for (const n of Object.values(state.npcs)) n.trust = trustRng.int(0, 4);
    state.encounters = state.encounters.filter((e) => e.regionId !== state.location);
    const writer = aiDialogueWriter(client, log);
    for (let i = 0; i < exchangesPerSeed; i++) {
      const npcs = talkableNpcs(ctx, state);
      if (!npcs.length) break;
      const npc = npcs[i % npcs.length]!;
      const options = talkOptions(ctx, state, npc.id);
      const choice = CHOICE_ORDER[i % CHOICE_ORDER.length]!;
      const option = options.find((o) => o.request.choice === choice) ?? options[0]!;
      const r: TalkResult = await talk(ctx, state, option.request, writer);
      state = r.state;
      report.dialogueLines++;
      if (!r.fallbackReason) report.dialogueAiUsed++;
      else {
        const why = r.fallbackReason.replace(/:.*$/, '');
        report.dialogueRejected[why] = (report.dialogueRejected[why] ?? 0) + 1;
      }
      if (report.samples.length < 8 && (i === 0 || i === 3)) {
        report.samples.push({ seed: code, npc: npc.name, player: option.label, line: r.line, source: r.fallbackReason ? `fallback (${r.fallbackReason.slice(0, 60)})` : 'AI' });
      }
    }

    report.calls += log.calls.length;
    report.callFailures += log.calls.filter((c) => !c.ok).length;
    for (const c of log.calls) if (c.ok) report.latency.push(c.latencyMs);
    tokens += log.calls.reduce((s, c) => s + c.promptTokens + c.completionTokens, 0);
    for (const o of log.outcomes) {
      const p = (report.byPurpose[o.purpose] ??= { n: 0, firstTry: 0, retry: 0, fallback: 0 });
      p.n++;
      if (o.attempts === 1) (report.firstTry++, p.firstTry++);
      else if (o.attempts === 2) (report.afterRetry++, p.retry++);
      else (report.fellBack++, p.fallback++);
    }
  }
  report.tokensPerRun = Math.round(tokens / Math.max(1, report.runs));
  return report;
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '-');
const percentile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};

const reports: ModelReport[] = [];
for (const name of wanted) {
  const config = settings.models.find((m) => m.name === name);
  if (!config) {
    console.error(`Unknown model "${name}". Known: ${settings.models.map((m) => m.name).join(', ')}`);
    process.exit(1);
  }
  process.stderr.write(`Running ${name} on ${codes.length} seeds...\n`);
  reports.push(await runModel(config));
}

const lines: string[] = [];
lines.push(`# Model harness: ${codes.length} seeds, ${exchangesPerSeed} NPC exchanges per seed`, '');
lines.push('| Model | Runs ended | Calls | Valid first try | Valid after retry | Fell back | Call failures | Latency p50 / p95 (ms) | Tokens per Run | AI lines used |');
lines.push('|---|---|---|---|---|---|---|---|---|---|');
for (const r of reports) {
  if (r.skipped) {
    lines.push(`| ${r.name} | skipped: ${r.skipped} | | | | | | | | |`);
    continue;
  }
  const outcomes = r.firstTry + r.afterRetry + r.fellBack;
  lines.push(
    `| ${r.name} | ${r.runsEnded}/${r.runs} | ${r.calls} | ${pct(r.firstTry, outcomes)} | ${pct(r.afterRetry, outcomes)} | ${pct(r.fellBack, outcomes)} | ${r.callFailures} | ${percentile(r.latency, 0.5)} / ${percentile(r.latency, 0.95)} | ${r.tokensPerRun} | ${pct(r.dialogueAiUsed, r.dialogueLines)} |`,
  );
}
lines.push('', '## By role', '', '| Model | Role | Requests | First try | Retry | Fell back |', '|---|---|---|---|---|---|');
for (const r of reports) {
  for (const [purpose, p] of Object.entries(r.byPurpose)) lines.push(`| ${r.name} | ${purpose} | ${p.n} | ${pct(p.firstTry, p.n)} | ${pct(p.retry, p.n)} | ${pct(p.fallback, p.n)} |`);
}
lines.push('', '## Why AI lines were not used', '');
for (const r of reports) {
  const reasons = Object.entries(r.dialogueRejected).map(([k, v]) => `${k} (${v})`).join(', ');
  if (!r.skipped) lines.push(`- **${r.name}**: ${reasons || 'none'}; seed flavor fell back on ${r.flavorFallbacks} of ${r.runs} seeds`);
}
lines.push('', '## Samples to read', '');
for (const r of reports) {
  if (r.skipped) continue;
  lines.push(`### ${r.name}`, '', `Opening: ${r.introSample}`, '');
  for (const s of r.samples) lines.push(`- ${s.seed}, **${s.npc}**. You: *${s.player}* — ${s.line} _(${s.source})_`);
  lines.push('');
}

const out = lines.join('\n');
console.log(out);
mkdirSync('reports', { recursive: true });
const file = `reports/model-harness-${new Date().toISOString().replace(/[:.]/g, '-')}.md`;
writeFileSync(file, out);
process.stderr.write(`\nSaved ${file}\n`);
