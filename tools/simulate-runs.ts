/**
 * Plays many Runs with bots and reports pacing.
 *   npm run sim                 (20 seeds x 5 styles)
 *   npm run sim -- 100          (100 seeds x 5 styles)
 *   npm run sim -- 1 DF-7K2M-Q9XA fighter --log   (one Run, step by step)
 */
import { Rng } from '../src/engine/rng.js';
import { randomSeedCode } from '../src/engine/seedCode.js';
import { BOT_STYLES, type BotStyle } from '../src/sim/bot.js';
import { simulateRun, type RunSummary } from '../src/sim/runner.js';
import { combatFightResolver, settleFinaleForBot } from '../src/sim/resolvers.js';

const args = process.argv.slice(2);
const count = Number(args.find((a) => /^\d+$/.test(a)) ?? 20);
const code = args.find((a) => /^[A-Z]{2}-/i.test(a));
const style = args.find((a) => (BOT_STYLES as string[]).includes(a)) as BotStyle | undefined;
const log = args.includes('--log');
const stub = args.includes('--stub');

const rng = new Rng('simulate-runs');
const codes = code ? [code] : Array.from({ length: count }, () => randomSeedCode('dark-fantasy', rng));
const styles = style ? [style] : BOT_STYLES;
const runs: RunSummary[] = [];

for (const c of codes) {
  for (const s of styles) {
    const summary = await simulateRun(c, s, {
      ...(stub ? {} : { fightResolver: combatFightResolver }),
      settleFinale: settleFinaleForBot(s),
      onStep: log
        ? (st, label) =>
            console.log(`[${st.clock.minutes.toFixed(1)}m p${st.pressure}] ${label}` +
              (st.journal.length ? `\n      ${st.journal.at(-1)!.text}` : ''))
        : undefined,
    });
    runs.push(summary);
    if (log) {
      console.log('\nJournal:');
      for (const j of summary.finalState.journal) console.log(`  ${j.minute.toFixed(1)}m [${j.kind}] ${j.text}`);
    }
  }
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pct = (n: number, d: number) => `${((100 * n) / Math.max(1, d)).toFixed(0)}%`;
console.log(`\n${runs.length} Runs (${codes.length} seeds x ${styles.length} styles)`);
const header = ['style', 'ended', 'stuck', 'minutes', 'fights', 'won', 'lost', 'avoided', 'pressure', 'events', 'recov', 'endings'];
console.log(header.join('\t'));
for (const s of styles) {
  const rs = runs.filter((r) => r.style === s);
  const endings = new Map<string, number>();
  for (const r of rs) endings.set(r.endingId ?? r.outcome, (endings.get(r.endingId ?? r.outcome) ?? 0) + 1);
  console.log(
    [
      s.padEnd(8),
      pct(rs.filter((r) => r.outcome === 'ended').length, rs.length),
      rs.filter((r) => r.stuck).length,
      avg(rs.map((r) => r.minutes)).toFixed(1),
      avg(rs.map((r) => r.fights)).toFixed(1),
      avg(rs.map((r) => r.fightsWon)).toFixed(1),
      avg(rs.map((r) => r.fightsLost)).toFixed(1),
      avg(rs.map((r) => r.fightsAvoided)).toFixed(1),
      avg(rs.map((r) => r.peakPressure)).toFixed(1),
      avg(rs.map((r) => r.events.length)).toFixed(1),
      rs.reduce((a, r) => a + r.recoveries, 0),
      [...endings].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' '),
    ].join('\t'),
  );
}
const all = runs.filter((r) => r.style !== 'pacifist');
const inRange = all.filter((r) => r.fights >= 8 && r.fights <= 10).length;
const lengthOk = runs.filter((r) => r.minutes >= 30 && r.minutes <= 45).length;
console.log(`\nNon-pacifist Runs with 8-10 Fights: ${pct(inRange, all.length)}`);
console.log(`Runs lasting 30-45 minutes: ${pct(lengthOk, runs.length)}`);
const allEndings = new Set(runs.map((r) => r.endingId).filter(Boolean));
console.log(`Distinct Endings reached: ${allEndings.size} (${[...allEndings].join(', ')})`);
