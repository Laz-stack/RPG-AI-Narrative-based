/** A readable, spoiler-full summary of a Run Seed, for debugging and review. */
import type { GenrePack } from '../content/loader.js';
import type { Requirement, Route, RunSeed } from '../runSeed.js';

export function describeRunSeed(seed: RunSeed, pack: GenrePack): string {
  const fact = (id: string) => seed.facts.find((f) => f.id === id)?.text ?? id;
  const npc = (id: string) => seed.npcs.find((n) => n.id === id)?.name ?? id;
  const region = (id: string) => seed.regions.find((r) => r.id === id)?.name ?? id;
  const item = (id: string) => seed.items.find((i) => i.id === id)?.name ?? id;
  const beat = (id: string) => seed.beats.find((b) => b.id === id)?.title ?? id;
  const cls = (id: string | null) => (id ? (pack.classes.find((c) => c.id === id)?.name ?? id) : '-');
  const req = (r: Requirement) =>
    r.kind === 'npc' ? `${npc(r.id)} present`
      : r.kind === 'ally' ? `${npc(r.id)} trusts you`
        : r.kind === 'item' ? `has ${item(r.id)}`
          : `after "${beat(r.id)}"`;
  const route = (r: Route) =>
    `    [${r.approach}] ${r.text}  @${region(r.regionId)}${r.requires.length ? `  needs: ${r.requires.map(req).join(', ')}` : ''}`;

  const lines: string[] = [];
  lines.push(`Seed ${seed.seedCode}  (${pack.meta.name}${seed.attempt ? `, attempt ${seed.attempt}` : ''}${seed.fallback ? ', FALLBACK' : ''})`);
  lines.push(`Final Beat: ${seed.finale.title} [${seed.finale.type}]  ${seed.finale.brief}`);
  lines.push(`Truth: ${seed.truth.name}. ${fact(seed.truth.revealFactId)}`);
  lines.push(`Antagonist: ${npc(seed.antagonist.npcId)}, ${seed.antagonist.title}; ${seed.antagonist.motive}`);
  lines.push(`Twist (${seed.twist.betrayal}): ${fact(seed.twist.factId)}`);
  lines.push(`Player class: ${cls(seed.playerClassId)}`);
  lines.push('');
  lines.push('Regions:');
  for (const r of seed.regions) {
    const lock = seed.locks.find((l) => l.id === r.lockId);
    lines.push(`  ${r.name} (${r.kind}, depth ${r.depth}) - ${r.scenery}${lock ? `  LOCK: ${lock.name}` : ''}`);
    if (lock) for (const lr of lock.routes) lines.push(route(lr));
  }
  lines.push('');
  lines.push('Factions:');
  for (const f of seed.factions) lines.push(`  ${f.name}: wants ${f.want}; fears ${f.fear}`);
  lines.push('');
  lines.push('Key NPCs:');
  for (const n of seed.npcs) {
    lines.push(
      `  ${n.name} - ${n.isAntagonist ? 'ANTAGONIST' : n.archetype}, ${n.occupation} @${region(n.homeRegionId)}` +
        `  class: ${cls(n.classId)}${n.trueForm ? `  TRUE FORM: ${n.trueForm.title}` : ''}`,
    );
    lines.push(`    secret: ${fact(n.secretFactId)}`);
    if (n.favor) lines.push(`    favor: [${n.favor.approach}] ${n.favor.text}`);
  }
  lines.push('');
  lines.push('Beats:');
  for (const b of seed.beats) {
    lines.push(`  ${b.index + 1}. ${b.title}${b.final ? ' (FINAL)' : ''} - ${b.summary}`);
    for (const r of b.routes) lines.push(route(r));
  }
  lines.push('');
  lines.push('Items:');
  for (const i of seed.items) lines.push(`  ${i.name} in ${region(i.regionId)} (${i.spot})`);
  lines.push('');
  lines.push(`Encounters: ${seed.encounters.map((e) => `${region(e.regionId)}/${e.spot} x${e.enemyIds.length}`).join('; ')}`);
  return lines.join('\n');
}
