/**
 * Plays many Fights with the bot party to find balance problems.
 *   npm run combat-bot              (default sweep)
 *   npm run combat-bot -- --log     (print one Fight blow by blow)
 */
import { runBattle, startBattle } from '../src/engine/combat/battle.js';
import { battleToFightResult, botPartyPolicy, simulatedDefense } from '../src/engine/combat/policies.js';
import { levelFromBeats, scaledClassStats } from '../src/engine/combat/stats.js';
import type { PendingFight } from '../src/engine/world/state.js';
import { makeContext, newRun } from '../src/sim/runner.js';
import { Rng } from '../src/engine/rng.js';
import { randomSeedCode } from '../src/engine/seedCode.js';

const log = process.argv.includes('--log');
const rng = new Rng('combat-bot');
const ctx = makeContext(randomSeedCode('dark-fantasy', rng));
const playable = ctx.pack.classes.filter((c) => c.playable);

interface Row { label: string; wins: number; n: number; minutes: number[]; rounds: number[]; hpLeft: number[] }
const rows: Row[] = [];

function scenario(label: string, beats: number, partySize: number, tier: number, enemies: number, skill: number, boss?: string) {
  const row: Row = { label, wins: 0, n: 0, minutes: [], rounds: [], hpLeft: [] };
  for (let i = 0; i < 300; i++) {
    const state = newRun(ctx);
    state.beats = ctx.seed.beats.slice(0, beats).map((b) => b.id);
    const classes = rng.sample(playable, partySize);
    state.party = classes.map((cls, j) => {
      const s = scaledClassStats(cls, levelFromBeats(beats));
      return { id: j === 0 ? 'player' : ctx.seed.npcs[j]!.id, classId: cls.id, hp: s.maxHp, maxHp: s.maxHp, resource: s.maxResource, maxResource: s.maxResource };
    });
    const region = ctx.seed.regions.find((r) => r.depth === Math.min(tier, 2))!;
    const template = ctx.pack.regions.find((t) => t.id === region.templateId)!;
    const fight: PendingFight = {
      id: `sim-${label}-${i}`,
      source: { kind: 'event', eventId: 'sim' },
      enemyIds: Array.from({ length: enemies }, () => rng.pick(template.enemies)),
      bossNpcIds: boss ? [ctx.seed.antagonist.npcId] : [],
      bossClassIds: boss ? [boss] : [],
      tier,
      decisive: !!boss,
      regionId: region.id,
    };
    state.clock.minutes = i;
    const b = startBattle(ctx.seed, ctx.pack, state, fight);
    runBattle(b, ctx.pack, botPartyPolicy, simulatedDefense(skill, { key: `${label}/${i}` }));
    if (log && i === 0 && label.includes('boss')) for (const e of b.log) console.log(`  r${e.round} ${e.text}`);
    const r = battleToFightResult(b);
    row.n++;
    if (r.outcome === 'won') row.wins++;
    row.minutes.push(r.minutes);
    row.rounds.push(b.round);
    const party = b.combatants.filter((c) => c.side === 'party');
    row.hpLeft.push(party.reduce((s, c) => s + c.hp, 0) / party.reduce((s, c) => s + c.maxHp, 0));
  }
  rows.push(row);
}

for (const skill of [0.3, 0.55, 0.85]) {
  scenario(`early solo t0 x1 skill${skill}`, 0, 1, 0, 1, skill);
  scenario(`early solo t0 x2 skill${skill}`, 0, 1, 0, 2, skill);
  scenario(`mid duo t1 x2 skill${skill}`, 2, 2, 1, 2, skill);
  scenario(`mid trio t1 x3 skill${skill}`, 2, 3, 1, 3, skill);
  scenario(`late trio t2 x3 skill${skill}`, 4, 3, 2, 3, skill);
  scenario(`betrayal duo boss t1 skill${skill}`, 3, 2, 1, 1, skill, 'choir-demon');
  scenario(`finale trio boss t2 skill${skill}`, 4, 3, 2, 2, skill, ctx.seed.antagonist.classId);
  scenario(`finale solo boss t2 skill${skill}`, 4, 1, 2, 0, skill, ctx.seed.antagonist.classId);
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
console.log(['scenario'.padEnd(36), 'win%', 'min', 'rounds', 'hpLeft'].join('\t'));
for (const r of rows) {
  console.log([r.label.padEnd(36), ((100 * r.wins) / r.n).toFixed(0), avg(r.minutes).toFixed(2), avg(r.rounds).toFixed(1), avg(r.hpLeft).toFixed(2)].join('\t'));
}
