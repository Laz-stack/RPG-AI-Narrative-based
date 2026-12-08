/**
 * Leak check: does a line of dialogue hint at a fact the speaker may not say?
 *
 * Each fact gets a signature: its content words that are not already public
 * (names of places, people and factions the player can see, plus the facts the
 * speaker may use). A line leaks a fact when it uses one of the fact's rare
 * proper nouns, or enough of its signature words. False alarms only cost a
 * pre-written line, so the check leans strict.
 */
import type { Fact } from '../runSeed.js';
import type { EngineContext } from '../world/actions.js';
import type { WorldState } from '../world/state.js';

const STOPWORDS = new Set(
  `a an the and or but if of to in on at by for from with without into onto over under about after before
  than then that this these those there their them they theirs he she his her him it its is are was were be been
  being have has had do does did not no nor so too very can could will would shall should may might must
  you your yours we our us i me my mine who whom whose which what when where why how all any each every some
  one two first last same other others just only also still even ever never always now here out up down off
  again once more most much many few own such know knows known says said tell told
  let lets take takes took taken say come came show shows hold holds held man men woman life way long start
  started hear heard half save give gave given make made get got go goes went see saw seen look want need keep
  kept like well back time day days night people thing nothing something everything someone anyone exactly
  secretly before used use put find found think thought mean right wrong good bad old new great little
  away yes yet because while until since though both either neither enough already along around behind
  across toward towards near far inside outside`
    .split(/\s+/)
    .filter(Boolean),
);

function stem(word: string): string {
  let w = word.toLowerCase().replace(/'s$/, '');
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s')) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

function words(text: string): string[] {
  return text.match(/[A-Za-z][A-Za-z'-]*/g)?.flatMap((w) => w.split('-')) ?? [];
}

function contentStems(text: string): Set<string> {
  return new Set(words(text).filter((w) => w.length >= 3 && !STOPWORDS.has(w.toLowerCase())).map(stem));
}

export interface FactSignature {
  factId: string;
  /** Rare capitalized words: any one of them is a leak. */
  strong: Set<string>;
  /** Other content words: enough of them together is a leak. */
  weak: Set<string>;
  /** How many weak words make a leak. */
  threshold: number;
  /** False when nothing in the fact sets it apart from what is already public. */
  detectable: boolean;
}

export function signatureOf(fact: Fact, publicText: string): FactSignature {
  const pub = contentStems(publicText);
  const ws = words(fact.text);
  const strong = new Set<string>();
  ws.forEach((w, i) => {
    if (i > 0 && /^[A-Z]/.test(w) && w.length >= 3 && !STOPWORDS.has(w.toLowerCase()) && !pub.has(stem(w))) strong.add(stem(w));
  });
  const weak = new Set([...contentStems(fact.text)].filter((w) => !pub.has(w) && !strong.has(w)));
  // One ordinary word is never enough; long facts need about half their rare words.
  const threshold = Math.max(2, Math.ceil(weak.size * 0.5));
  return { factId: fact.id, strong, weak, threshold, detectable: strong.size > 0 || weak.size >= 2 };
}

/** Facts the line hints at, by id. */
export function findLeaks(line: string, forbidden: Fact[], publicText: string): string[] {
  const used = contentStems(line);
  // Proper nouns only count when used as names ("the Harbor Master", not "the harbor wall").
  const names = new Set(words(line).filter((w) => /^[A-Z]/.test(w)).map(stem));
  const out: string[] = [];
  for (const fact of forbidden) {
    const sig = signatureOf(fact, publicText);
    const strongHit = [...sig.strong].some((w) => names.has(w));
    const weakHits = [...sig.weak].filter((w) => used.has(w)).length;
    if (strongHit || (sig.weak.size >= 2 && weakHits >= sig.threshold)) out.push(fact.id);
  }
  return out;
}

/**
 * Everything the speaker may say without breaking the known-facts rule: names
 * of people, places, factions and items, the objective, and the allowed facts.
 * Facts the player knows but the speaker does not are NOT public to them.
 */
export function publicTextOf(ctx: EngineContext, _state: WorldState, allowedFactIds: string[]): string {
  const { seed, pack } = ctx;
  const parts: string[] = [
    seed.finale.title,
    seed.finale.brief,
    ...Object.values(pack.meta.displayNames),
    ...seed.npcs.flatMap((n) => [n.name, n.occupation, n.want, n.fear]),
    ...seed.regions.map((r) => `${r.name} ${r.description}`),
    ...seed.factions.map((f) => `${f.name} ${f.want}`),
    ...seed.items.map((i) => i.name),
    ...allowedFactIds.map((id) => seed.facts.find((f) => f.id === id)?.text ?? ''),
  ];
  return parts.join(' ');
}
