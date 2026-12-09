import './styles.css';
import { affordableSkills, attackTiming, combatant, currentActor, living, validTargets, type Battle, type DefenseRequest, type DefenseResult, type PartyChoice } from '../../src/engine/combat/battle.js';
import { timingFor, type TapResult } from '../../src/engine/combat/timing.js';
import type { Skill } from '../../src/engine/content/schema.js';
import { talkableNpcs, talkOptions, type TalkRequest } from '../../src/engine/dialogue/dialogue.js';
import { composeEpilogue, finaleOptions, loadEndings } from '../../src/engine/endings.js';
import { allRoutesNow, availableActions, type Action } from '../../src/engine/world/actions.js';
import { computeMetrics } from '../../src/engine/world/conditions.js';
import { MINUTES_PER_DAY, PRESSURE_MAX, type JournalEntry } from '../../src/engine/world/state.js';
import { beginBattle, chaseSpec, defenseFrom, enemyTurn, feintAt, fightResult, isPartyTurn, playerChoice, strikeSpec, travelMs, windowMs } from './battle.js';
import { buzz, timedTap } from './tap.js';
import { clearSave, Game, hasSave, loadSettings, saveSettings, testConnection, type Settings } from './game.js';
import { ICONS, type IconName } from './icons.js';
import { joystick } from './roam/joystick.js';
import { bearing, isNight, layoutVillage, type Spot, type SpotKind } from './roam/layout.js';
import { RoamScene } from './roam/scene.js';

// ---------------------------------------------------------------------------
// App state

type Screen =
  | { kind: 'title'; error?: string }
  | { kind: 'world' }
  | { kind: 'talk'; npcId: string; lines: { who: 'you' | 'them'; text: string }[] }
  | { kind: 'battle' }
  | { kind: 'chase' }
  | { kind: 'finale' }
  | { kind: 'epilogue' }
  | { kind: 'log'; tab: 'journal' | 'clues' | 'people' }
  | { kind: 'settings'; back: Screen; note?: string };

interface BattleUi {
  b: Battle;
  phase: 'choose' | 'target' | 'enemy' | 'strike' | 'run' | 'over';
  skillId?: string;
  /** Text in the rose window's centre. */
  centre: string;
  centreTone: 'calm' | 'threat' | 'parried' | 'dodged' | 'hit';
  /** 0..1 progress of the light round the rose, or null when idle. */
  light: number | null;
  tapArmed: boolean;
}

const app = document.getElementById('app')!;
let settings: Settings = loadSettings();
let game: Game | null = null;
let screen: Screen = { kind: 'title' };
let battle: BattleUi | null = null;
let chase: ChaseUi | null = null;

interface ChaseUi {
  results: TapResult[];
  /** The obstacle for the current step. */
  prompt: string;
  phase: 'ready' | 'running' | 'done';
  verdict: string;
  /** 0..1 progress of the light along the path. */
  light: number;
}
let busy = false;
/** Journal length the player has already seen; newer entries are lit. */
let seenJournal = 0;

const handlers = new Map<string, () => void>();
let handlerSeq = 0;
function on(fn: () => void): string {
  const id = `h${handlerSeq++}`;
  handlers.set(id, fn);
  return id;
}

app.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-h]');
  if (!el || el.hasAttribute('disabled') || busy) return;
  handlers.get(el.dataset.h!)?.();
});

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function icon(name: IconName): string {
  return `<span class="roundel">${ICONS[name]}</span>`;
}

function go(next: Screen): void {
  screen = next;
  render();
}

async function run(task: () => Promise<void>, note = 'The tide turns…'): Promise<void> {
  if (busy) return;
  busy = true;
  document.body.dataset.busy = note;
  try {
    await task();
  } catch (err) {
    console.error(err);
    alertPane((err as Error).message);
  } finally {
    busy = false;
    delete document.body.dataset.busy;
  }
}

function alertPane(text: string): void {
  const el = document.createElement('div');
  el.className = 'toast pane glass-ruby';
  el.setAttribute('role', 'alert');
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}

// ---------------------------------------------------------------------------
// Routing after each step

function settle(): void {
  if (!game) return go({ kind: 'title' });
  const st = game.state;
  if (st.status.kind === 'ended') return go({ kind: 'epilogue' });
  if (st.pendingChase) {
    chase = { results: [], prompt: '', phase: 'ready', verdict: '', light: 0 };
    go({ kind: 'chase' });
    void runChase();
    return;
  }
  if (st.pendingFight) {
    battle = { b: beginBattle(game.ctx, st), phase: 'choose', centre: '', centreTone: 'calm', light: null, tapArmed: false };
    go({ kind: 'battle' });
    void advanceBattle();
    return;
  }
  if (st.status.kind === 'finale') return go({ kind: 'finale' });
  go({ kind: 'world' });
}

async function doAction(action: Action): Promise<void> {
  await run(async () => {
    if (!game) return;
    seenJournal = game.state.journal.length;
    await game.act(action);
    settle();
  });
}

// ---------------------------------------------------------------------------
// Title

function renderTitle(s: Extract<Screen, { kind: 'title' }>): string {
  const save = hasSave();
  const ai = settings.ai.apiKey && settings.ai.model ? `Your model: ${esc(settings.ai.model)}` : 'No model set up: the rules tell the story';
  const cont = save
    ? `<button class="pane glass-amber lit act" data-h="${on(() => resumeRun())}">
        ${icon('story')}<span class="act-text"><span class="act-title">Continue the Run</span><span class="act-sub">${esc(save.seedCode)} · saved ${esc(when(save.savedAt))}</span></span></button>`
    : '';
  return `
  <main class="window title-window">
    <header class="arch arch-tall" style="--tide:.2">
      ${archSvg()}
      ${water()}
      <div class="arch-text">
        <h1 class="wordmark">Hollowtide</h1>
        <p class="arch-line">A drowning coast, a different story every time.</p>
      </div>
    </header>
    <section class="stack">
      ${cont}
      <button class="pane ${save ? 'glass-cobalt' : 'glass-amber lit'} act" data-h="${on(() => newRun(null))}">
        ${icon('tide')}<span class="act-text"><span class="act-title">Begin a new Run</span><span class="act-sub">A fresh seed, a new truth to find</span></span></button>
      <form class="pane glass-clear seed-form" data-seed-form>
        <label for="seed">Play a seed code</label>
        <div class="seed-row">
          <input id="seed" name="seed" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="DF-XXXX-XXXX" maxlength="12" inputmode="text">
          <button class="pane glass-cobalt small" type="submit">Begin</button>
        </div>
        ${s.error ? `<p class="form-error" role="alert">${esc(s.error)}</p>` : ''}
      </form>
    </section>
    <footer class="dock">
      <button class="pane glass-clear dock-btn" data-h="${on(() => go({ kind: 'settings', back: { kind: 'title' } }))}">${ICONS.menu}<span>Settings</span></button>
      <p class="dock-note">${ai}</p>
    </footer>
  </main>`;
}

function when(t: number): string {
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(t).toLocaleDateString();
}

async function newRun(code: string | null): Promise<void> {
  await run(async () => {
    game = await Game.start(code, settings);
    seenJournal = 0;
    settle();
  }, 'A seed takes root…');
}

function resumeRun(): void {
  game = Game.resume(settings);
  if (!game) return go({ kind: 'title', error: 'That save could not be read. Begin a new Run.' });
  seenJournal = game.state.journal.length - 3;
  settle();
}

// ---------------------------------------------------------------------------
// The world: one lancet window

const APPROACH_WORDS: Record<string, string> = { talk: 'by words', sneak: 'unseen', steal: 'by theft', read: 'by study', fight: 'by force' };

interface Pane {
  icon: IconName;
  title: string;
  sub: string;
  glass: 'amber' | 'cobalt' | 'ruby' | 'violet' | 'sea' | 'clear';
  lit?: boolean;
  handler: () => void;
  /** Where it stands in the 3D village. */
  at?: { id: string; kind: SpotKind; name: string; full: string };
}

function npcSpot(id: string): NonNullable<Pane['at']> {
  const npc = game!.ctx.seed.npcs.find((n) => n.id === id);
  const name = npc?.name ?? 'Someone';
  return { id: `npc-${id}`, kind: 'person', name: name.split(' ')[0]!, full: name };
}

function worldPanes(g: Game): { heading: string; panes: Pane[] }[] {
  const { ctx, state } = g;
  const options = availableActions(ctx, state);
  const routes = new Map(allRoutesNow(ctx.seed, state).map((r) => [r.route.id, r]));
  const groups: { heading: string; panes: Pane[] }[] = [];
  const encounter = options.filter((o) => o.action.type === 'encounter');
  if (encounter.length) {
    const first = encounter[0]!.action as Extract<Action, { type: 'encounter' }>;
    const enc = state.encounters.find((e) => e.id === first.encounterId)!;
    const names = enc.enemyIds.map((id) => ctx.pack.enemies.find((e) => e.id === id)?.name ?? id);
    groups.push({
      heading: `Enemies at ${enc.spot}`,
      panes: encounter.map((o) => {
        const a = o.action as Extract<Action, { type: 'encounter' }>;
        const words: [string, string] = ({ fight: ['Fight them', 'Steel decides it'], sneak: ['Slip past', 'Unseen, if luck holds'], talk: ['Talk your way past', 'Words, if they listen'] } as const satisfies Record<string, readonly [string, string]>)[a.approach] as [string, string];
        return { icon: a.approach, title: words[0], sub: `${words[1]} · ${names.join(', ')}`, glass: a.approach === 'fight' ? 'ruby' : 'cobalt', lit: a.approach === 'fight', handler: () => doAction(a), at: { id: `enemies-${enc.id}`, kind: 'enemy', name: 'Danger', full: `Enemies at ${enc.spot}` } } satisfies Pane;
      }),
    });
  }

  const story: Pane[] = [];
  const side: Pane[] = [];
  for (const o of options) {
    if (o.action.type !== 'route') continue;
    const entry = routes.get(o.action.routeId);
    if (!entry) continue;
    const { route, owner } = entry;
    const a = o.action;
    const ownerLabel = owner.kind === 'beat' ? (route.finale ? 'The end' : 'Story') : owner.kind === 'lock' ? 'A way opens' : `A favor for ${ctx.seed.npcs.find((n) => n.id === owner.id)?.name ?? 'someone'}`;
    const pane: Pane = {
      icon: owner.kind === 'beat' ? (route.approach as IconName) : owner.kind === 'lock' ? 'lock' : 'favor',
      title: cap(route.text),
      sub: `${ownerLabel} · ${APPROACH_WORDS[route.approach] ?? route.approach}`,
      glass: owner.kind === 'beat' ? 'clear' : owner.kind === 'lock' ? 'cobalt' : 'violet',
      handler: () => doAction(a),
      at:
        owner.kind === 'beat'
          ? { id: `route-${route.id}`, kind: 'story', name: route.finale ? 'The end' : cap(APPROACH_WORDS[route.approach] ?? 'Story'), full: route.finale ? 'The end' : `The story, ${APPROACH_WORDS[route.approach] ?? 'onward'}` }
          : owner.kind === 'lock'
            ? { id: `route-${route.id}`, kind: 'lock', name: 'A way', full: 'A way opens' }
            : npcSpot(owner.id),
    };
    (owner.kind === 'beat' ? story : side).push(pane);
  }
  // Amber is the lamp: only the one primary action carries it.
  if (story[0]) Object.assign(story[0], { lit: true, glass: 'amber' as const });
  if (story.length) groups.push({ heading: 'The story', panes: story });

  const here: Pane[] = [...side];
  for (const o of options) {
    if (o.action.type === 'chest') {
      const a = o.action;
      const item = ctx.seed.items.find((i) => i.id === a.itemId)!;
      here.push({ icon: 'chest', title: `Search the ${item.spot}`, sub: `Something is hidden here`, glass: 'sea', handler: () => doAction(a), at: { id: `chest-${a.itemId}`, kind: 'chest', name: 'Hidden', full: cap(item.spot) } });
    }
    if (o.action.type === 'recruit') {
      const a = o.action;
      const npc = ctx.seed.npcs.find((n) => n.id === a.npcId)!;
      const cls = ctx.pack.classes.find((c) => c.id === npc.classId);
      here.push({ icon: 'recruit', title: `Ask ${npc.name} to join you`, sub: `${cls?.name ?? 'Companion'} · fights at your side`, glass: 'violet', handler: () => doAction(a), at: npcSpot(npc.id) });
    }
  }
  if (!encounter.length) {
    for (const npc of talkableNpcs(ctx, state)) {
      const s = state.npcs[npc.id]!;
      if (s.inParty) continue;
      here.push({ icon: 'person', title: `Speak with ${npc.name}`, sub: `${cap(npc.occupation)} · ${moodWords(s.trust, s.fear)}`, glass: 'violet', handler: () => go({ kind: 'talk', npcId: npc.id, lines: [] }), at: npcSpot(npc.id) });
    }
  }
  if (here.length) groups.push({ heading: 'Here', panes: here });

  const roads: Pane[] = [];
  for (const o of options) {
    if (o.action.type !== 'travel') continue;
    const a = o.action;
    const region = ctx.seed.regions.find((r) => r.id === a.regionId)!;
    const visited = state.visitedRegions.includes(region.id);
    roads.push({ icon: 'travel', title: region.name, sub: visited ? 'You have been here' : 'Not yet walked', glass: 'cobalt', handler: () => doAction(a), at: { id: `road-${region.id}`, kind: 'road', name: region.name, full: region.name } });
  }
  const rest = options.find((o) => o.action.type === 'rest');
  if (rest) roads.push({ icon: 'rest', title: 'Rest until morning', sub: 'Heals everyone · a day passes · the Tide rises', glass: 'clear', handler: () => doAction(rest.action), at: { id: 'rest', kind: 'rest', name: 'Rest', full: 'A lamp to rest by' } });
  if (roads.length) groups.push({ heading: encounter.length ? 'Or turn back' : 'Roads', panes: roads });
  return groups;
}

function moodWords(trust: number, fear: number): string {
  const t = trust <= -2 ? 'hostile' : trust < 0 ? 'cold' : trust === 0 ? 'wary' : trust === 1 ? 'warming' : trust === 2 ? 'friendly' : 'trusts you';
  return fear >= 3 ? `${t}, afraid of you` : fear >= 1 ? `${t}, uneasy` : t;
}

function paneButton(p: Pane): string {
  return `<button class="pane glass-${p.glass}${p.lit ? ' lit' : ''} act" data-h="${on(p.handler)}">
    ${icon(p.icon)}<span class="act-text"><span class="act-title">${esc(p.title)}</span><span class="act-sub">${esc(p.sub)}</span></span></button>`;
}

function partyStrip(g: Game): string {
  return `<section class="party" aria-label="Party">${g.state.party
    .map((m) => {
      const name = m.id === 'player' ? 'You' : (g.ctx.seed.npcs.find((n) => n.id === m.id)?.name.split(' ')[0] ?? m.id);
      const share = Math.max(0, Math.min(1, m.hp / m.maxHp));
      return `<div class="member pane glass-clear${share < 0.35 ? ' low' : ''}">
        <span class="member-name">${esc(name)}</span>
        <span class="bar" style="--fill:${share.toFixed(3)}"><span></span></span>
        <span class="member-hp">${m.hp}<span class="of">/${m.maxHp}</span></span>
      </div>`;
    })
    .join('')}</section>`;
}

function journalPane(e: JournalEntry, fresh: boolean): string {
  const tone = e.kind === 'clue' ? 'violet' : e.kind === 'event' ? 'sea' : e.kind === 'fight' ? 'ruby' : 'clear';
  if (e.kind === 'system') return '';
  return `<p class="entry pane glass-${tone}${fresh ? ' fresh' : ''}">${e.kind === 'clue' ? '<span class="tag">Clue</span> ' : ''}${esc(e.text)}</p>`;
}

function renderWorld(g: Game): string {
  const { ctx, state } = g;
  const region = ctx.seed.regions.find((r) => r.id === state.location)!;
  const line = g.flavor.regions[region.id] ?? region.description;
  const tide = state.pressure / PRESSURE_MAX;
  const entries = state.journal.map((e, idx) => ({ e, idx })).filter(({ e }) => e.kind !== 'system');
  const freshCount = entries.filter(({ idx }) => idx >= seenJournal).length;
  const recent = entries.slice(-Math.max(3, Math.min(6, freshCount)));
  const groups = worldPanes(g);
  return `
  <main class="window world" style="--tide:${tide.toFixed(2)}">
    ${flood()}
    <header class="arch">
      ${archSvg()}
      <div class="arch-text">
        <h1 class="region">${esc(region.name)}</h1>
        <p class="arch-line">${esc(line)}</p>
        <p class="status"><span>Day ${state.clock.day}</span><span class="tide-word">${ICONS.tide}The Tide ${state.pressure} of ${PRESSURE_MAX}</span></p>
      </div>
    </header>
    ${partyStrip(g)}
    <section class="story" aria-live="polite" data-scroll-end>
      ${recent.map(({ e, idx }) => journalPane(e, idx >= seenJournal)).join('')}
    </section>
    <nav class="actions" aria-label="What you can do">
      ${groups.map((gr) => `<h2 class="group">${esc(gr.heading)}</h2>${gr.panes.map(paneButton).join('')}`).join('')}
    </nav>
    ${dock()}
  </main>`;
}


// ---------------------------------------------------------------------------
// The world in 3D: a stilt village to walk, with the window's panes as a HUD

/** How close the hero must stand to act on a thing. */
const NEAR = 2.6;
const COMPASS_SIZE = 4;
const KIND_ORDER: Record<SpotKind, number> = { story: 0, enemy: 1, person: 2, lock: 3, chest: 4, road: 5, rest: 6 };
const BEARING_WORDS = { here: 'here', ahead: 'ahead', left: 'left', right: 'right', behind: 'behind' } as const;

let roamScene: RoamScene | null = null;
let roamFailed = false;
/** The Region the village was last drawn for, to arrive at the right gate. */
let roamRegion = '';
let roamSpots: Spot<Pane>[] = [];
let roamSig = '';
let roamNearSig: string | null = null;
let stopKeys: (() => void) | null = null;

function useRoam(): boolean {
  return settings.view === 'roam' && !roamFailed && RoamScene.supported();
}

function stage(): HTMLElement {
  let el = document.getElementById('stage');
  if (!el) {
    el = document.createElement('div');
    el.id = 'stage';
    el.innerHTML = '<canvas aria-hidden="true"></canvas>';
    document.body.prepend(el);
  }
  return el;
}

/** Groups the world's panes by the thing they belong to, in order of importance. */
function roamThings(g: Game): { id: string; kind: SpotKind; name: string; choices: Pane[] }[] {
  const byId = new Map<string, { id: string; kind: SpotKind; name: string; full: string; choices: Pane[] }>();
  for (const group of worldPanes(g)) {
    for (const p of group.panes) {
      if (!p.at) continue;
      const t = byId.get(p.at.id) ?? { ...p.at, choices: [] };
      t.choices.push(p);
      byId.set(p.at.id, t);
    }
  }
  // With a person, speaking comes first; favors and asking them along follow.
  for (const t of byId.values()) if (t.kind === 'person') t.choices.sort((a, b) => Number(b.icon === 'person') - Number(a.icon === 'person'));
  return [...byId.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

function renderRoam(g: Game): string {
  const { ctx, state } = g;
  const region = ctx.seed.regions.find((r) => r.id === state.location)!;
  const night = isNight(state.clock.minutes, MINUTES_PER_DAY);
  const entries = state.journal.map((e, idx) => ({ e, idx })).filter(({ e }) => e.kind !== 'system');
  const latest = entries[entries.length - 1];
  const fresh = !!latest && latest.idx >= seenJournal;
  const line = fresh ? latest.e.text : (g.flavor.regions[region.id] ?? region.description);
  const cells = Array.from({ length: PRESSURE_MAX }, (_, i) => `<span${PRESSURE_MAX - i <= state.pressure ? ' class="risen"' : ''}></span>`).join('');
  return `
  <main class="roam" aria-label="${esc(region.name)}">
    <header class="roam-head">
      <div class="pane glass-cobalt lit roam-title">
        <h1 class="region">${esc(region.name)}</h1>
        <p class="roam-when">${night ? 'Night' : 'Day'} ${state.clock.day}</p>
        ${roamParty(g)}
      </div>
      <button class="pane glass-clear roam-btn" aria-label="Log" data-h="${on(() => go({ kind: 'log', tab: 'journal' }))}">${ICONS.log}</button>
      <button class="pane glass-clear roam-btn" aria-label="Menu" data-h="${on(() => go({ kind: 'settings', back: screen }))}">${ICONS.menu}</button>
    </header>
    <button class="pane glass-${fresh && latest?.e.kind === 'clue' ? 'violet' : 'clear'} roam-story${fresh ? ' fresh' : ''}" aria-live="polite" data-h="${on(() => go({ kind: 'log', tab: 'journal' }))}">
      <span>${esc(line)}</span>
    </button>
    <div class="tide-gauge" role="img" aria-label="The Tide: ${state.pressure} of ${PRESSURE_MAX}">${cells}</div>
    <p class="tide-label">Tide ${state.pressure} of ${PRESSURE_MAX}</p>
    <div class="joy" aria-hidden="true"><span class="knob"></span></div>
    <p class="sr-only">Arrow keys or W A S D to walk, Enter to act on what you stand by. The compass buttons walk you to each thing.</p>
    <section class="roam-acts" aria-live="polite" aria-label="What you can do here"></section>
    <nav class="compass" aria-label="Compass: tap a pane to walk there"></nav>
  </main>`;
}

function roamParty(g: Game): string {
  return `<ul class="roam-party" aria-label="Party">${g.state.party
    .map((m) => {
      const name = m.id === 'player' ? 'You' : (g.ctx.seed.npcs.find((n) => n.id === m.id)?.name.split(' ')[0] ?? m.id);
      const share = Math.max(0, Math.min(1, m.hp / m.maxHp));
      return `<li class="${share < 0.35 ? 'low' : ''}"><span>${esc(name)} · ${m.hp}/${m.maxHp}</span><span class="bar" style="--fill:${share.toFixed(3)}"><span></span></span></li>`;
    })
    .join('')}</ul>`;
}

/** Puts the village on the stage and wires the HUD to it. Called after each render of the world. */
function mountRoam(g: Game): void {
  const host = stage();
  try {
    roamScene ??= new RoamScene(host.querySelector('canvas')!);
  } catch (err) {
    console.error(err);
    roamFailed = true;
    return render();
  }
  const sc = roamScene;
  const { state } = g;
  const things = roamThings(g);
  const village = layoutVillage(state.location, things);
  roamSpots = village.spots;
  roamSig = '';
  roamNearSig = null;
  let arrive: { x: number; z: number } | undefined;
  if (roamRegion !== state.location) {
    const gate = village.spots.find((s) => s.id === `road-${roamRegion}`);
    // Step in from the gate you came through, toward the main boardwalk.
    if (gate) arrive = { x: gate.x - Math.sign(gate.x) * 2.2, z: gate.walk === 0 ? gate.z - Math.sign(gate.z + 18) * 2.2 : gate.z };
    roamRegion = state.location;
  }
  sc.onMove = (pos) => updateRoamHud(pos);
  sc.onArrive = () => app.querySelector<HTMLElement>('.roam-acts .lit.act')?.focus({ preventScroll: true });
  sc.setVillage(state.location, village, { tide: state.pressure / PRESSURE_MAX, night: isNight(state.clock.minutes, MINUTES_PER_DAY) }, arrive);
  sc.start();
  const joy = app.querySelector<HTMLElement>('.joy')!;
  stopKeys?.();
  stopKeys = joystick(joy, joy.querySelector('.knob')!, (x, z) => sc.setInput(x, z));
  host.onclick = (e) => {
    if (busy) return;
    const id = sc.spotAt(e.clientX, e.clientY);
    if (id) sc.walkTo(id);
  };
}

function unmountRoam(): void {
  roamScene?.stop();
  roamScene?.setInput(0, 0);
  stopKeys?.();
  stopKeys = null;
}

function nearestSpot(pos: { x: number; z: number }): Spot<Pane> | null {
  let best: Spot<Pane> | null = null;
  let bestD = NEAR;
  for (const s of roamSpots) {
    const d = Math.hypot(s.x - pos.x, s.z - pos.z);
    if (d <= bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

const SPOT_HEADINGS: Record<SpotKind, (s: Spot<Pane>) => string> = {
  story: (s) => s.choices[0]?.at?.full ?? 'The story',
  enemy: (s) => s.choices[0]?.at?.full ?? 'Enemies',
  person: (s) => s.choices[0]?.at?.full ?? s.name,
  lock: () => 'A way opens',
  chest: (s) => s.choices[0]?.at?.full ?? 'Something hidden',
  road: (s) => `Road to ${s.name}`,
  rest: () => 'A lamp to rest by',
};

/** The compass and name panes take the glass of the thing; amber stays on the lit act alone. */
const NEEDLE_GLASS: Record<SpotKind, string> = { story: 'clear', enemy: 'ruby', person: 'violet', lock: 'cobalt', chest: 'sea', road: 'cobalt', rest: 'clear' };

/**
 * Redraws the compass when where things lie changes, and the action stack
 * only when the thing you stand by changes, so focus and screen readers
 * are not disturbed while you walk.
 */
function updateRoamHud(pos: { x: number; z: number }): void {
  const acts = app.querySelector<HTMLElement>('.roam-acts');
  const compass = app.querySelector<HTMLElement>('.compass');
  if (!acts || !compass) return;
  const near = nearestSpot(pos);
  const dist = (s: Spot<Pane>) => Math.hypot(s.x - pos.x, s.z - pos.z);
  const others = roamSpots.filter((s) => s !== near).sort((p, q) => dist(p) - dist(q));
  // The nearest things, but always one way out when there is one.
  let picked = others.slice(0, COMPASS_SIZE);
  const road = others.find((s) => s.kind === 'road');
  if (road && !picked.includes(road)) picked = [...picked.slice(0, COMPASS_SIZE - 1), road];
  const shown = picked.map((s) => ({ s, b: bearing(pos, s, NEAR) }));
  // Left to right as the camera sees them.
  const order = { left: 0, ahead: 1, here: 1, behind: 2, right: 3 } as const;
  shown.sort((p, q) => order[p.b] - order[q.b] || p.s.x - q.s.x);

  const nearSig = near?.id ?? '';
  if (nearSig !== roamNearSig) {
    roamNearSig = nearSig;
    acts.innerHTML = near
      ? `<p class="pane glass-${NEEDLE_GLASS[near.kind]} lit acts-name">${esc(SPOT_HEADINGS[near.kind](near))}</p>
      ${near.choices
        .map((p, i) =>
          i === 0
            ? `<button class="pane glass-amber lit act" data-h="${on(p.handler)}">${icon(p.icon)}<span class="act-text"><span class="act-title">${esc(p.title)}</span><span class="act-sub">${esc(p.sub)}</span></span></button>`
            : `<button class="pane glass-${p.glass === 'amber' ? 'clear' : p.glass} act more" data-h="${on(p.handler)}"><span class="act-text"><span class="act-title">${esc(p.title)}</span></span></button>`,
        )
        .join('')}`
      : '';
  }
  const sig = shown.map((x) => `${x.s.id}:${x.b}`).join(',');
  if (sig === roamSig) return;
  roamSig = sig;
  compass.innerHTML = shown.length
    ? shown
        .map(
          ({ s, b }) =>
            `<button class="pane glass-${NEEDLE_GLASS[s.kind]} needle" data-h="${on(() => roamScene?.walkTo(s.id))}" aria-label="Walk to ${esc(SPOT_HEADINGS[s.kind](s))}, ${BEARING_WORDS[b]}">
          <span class="needle-name">${esc(s.name)}</span><span class="needle-way">${BEARING_WORDS[b]}</span></button>`,
        )
        .join('')
    : '<p class="compass-empty">Nothing else in sight</p>';
}

// Enter or E acts on the thing the hero stands at.
window.addEventListener('keydown', (e) => {
  if (screen.kind !== 'world' || !useRoam() || busy) return;
  if ((e.key === 'Enter' || e.code === 'KeyE') && !(e.target as HTMLElement).closest('button, input')) {
    app.querySelector<HTMLElement>('.roam-acts .lit.act')?.click();
  }
});

function dock(): string {
  return `<footer class="dock">
    <button class="pane glass-clear dock-btn" data-h="${on(() => go({ kind: 'log', tab: 'journal' }))}">${ICONS.log}<span>Log</span></button>
    <button class="pane glass-clear dock-btn" data-h="${on(() => go({ kind: 'log', tab: 'people' }))}">${ICONS.person}<span>People</span></button>
    <button class="pane glass-clear dock-btn" data-h="${on(() => go({ kind: 'settings', back: screen }))}">${ICONS.menu}<span>Menu</span></button>
  </footer>`;
}

function flood(): string {
  return '<div class="flood" aria-hidden="true"></div>';
}

function water(): string {
  return `<div class="water" aria-hidden="true"><svg viewBox="0 0 200 12" preserveAspectRatio="none"><path d="M0 6 Q25 0 50 6 T100 6 T150 6 T200 6 V12 H0z"/></svg></div>`;
}

function archSvg(): string {
  return `<svg class="arch-frame" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <pattern id="quarry" width="7" height="10" patternUnits="userSpaceOnUse"><path d="M3.5 0L7 5 3.5 10 0 5z" fill="none" stroke="currentColor" stroke-width="0.35"/></pattern>
      <clipPath id="lancet"><path d="M0 60V30C0 14 28 3 50 0C72 3 100 14 100 30V60z"/></clipPath>
    </defs>
    <g clip-path="url(#lancet)"><rect width="100" height="60" fill="url(#quarry)" class="quarry"/></g>
    <path class="came" d="M1.2 60V30C1.2 14.8 28.6 4.2 50 1.3C71.4 4.2 98.8 14.8 98.8 30V60" fill="none" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

// ---------------------------------------------------------------------------
// Talk

function renderTalk(g: Game, s: Extract<Screen, { kind: 'talk' }>): string {
  const npc = g.ctx.seed.npcs.find((n) => n.id === s.npcId)!;
  const st = g.state.npcs[npc.id]!;
  const options = talkOptions(g.ctx, g.state, npc.id);
  return `
  <main class="window talk">
    <header class="speaker pane glass-violet">
      <button class="back" aria-label="Back" data-h="${on(() => go({ kind: 'world' }))}">${ICONS.back}</button>
      <div>
        <h1 class="speaker-name">${esc(npc.name)}</h1>
        <p class="speaker-sub">${esc(cap(npc.occupation))} · ${esc(moodWords(st.trust, st.fear))}</p>
      </div>
    </header>
    <section class="exchange" aria-live="polite" data-scroll-end>
      ${s.lines.length ? '' : `<p class="entry pane glass-clear">${esc(npc.name)} looks up as you come near.</p>`}
      ${s.lines.map((l, i) => `<p class="entry pane ${l.who === 'you' ? 'you glass-clear' : 'glass-violet'}${i >= s.lines.length - 2 ? ' fresh' : ''}">${esc(l.text)}</p>`).join('')}
    </section>
    <nav class="actions" aria-label="What you say">
      ${options
        .map((o) => {
          const glass = o.request.choice === 'threaten' ? 'ruby' : o.request.choice === 'ask-about' ? 'sea' : 'violet';
          if (o.request.choice === 'ask-about' && s.lines.some((l) => l.text === o.label)) return '';
          return `<button class="pane glass-${glass} act say" data-h="${on(() => say(o.request, o.label))}"><span class="act-text"><span class="act-title">${esc(o.label)}</span></span></button>`;
        })
        .join('')}
      <button class="pane glass-clear act" data-h="${on(() => go({ kind: 'world' }))}">${icon('back')}<span class="act-text"><span class="act-title">Take your leave</span></span></button>
    </nav>
  </main>`;
}

async function say(req: TalkRequest, label: string): Promise<void> {
  await run(async () => {
    if (!game || screen.kind !== 'talk') return;
    const r = await game.talk(req);
    const lines = [...screen.lines, { who: 'you' as const, text: label }, { who: 'them' as const, text: r.line }];
    if (r.state.pendingFight || r.state.status.kind !== 'playing') return settle();
    go({ kind: 'talk', npcId: screen.npcId, lines });
  }, 'They consider it…');
}

// ---------------------------------------------------------------------------
// Battle: the rose window

const PETALS = 12;

function roseSvg(ui: BattleUi): string {
  const lit = ui.light === null ? 0 : Math.floor(ui.light * PETALS);
  const petals = Array.from({ length: PETALS }, (_, i) => {
    // Petal 0 sits at the bottom; the light climbs both sides to the mark at the top.
    const side = i % 2 === 0 ? 1 : -1;
    const step = Math.floor(i / 2) + 1;
    const angle = 180 - side * step * (180 / (PETALS / 2 + 1));
    const on = i < lit;
    return `<path class="petal${on ? ' on' : ''}" d="M0 -30 C9 -38 9 -58 0 -66 C-9 -58 -9 -38 0 -30z" transform="rotate(${angle.toFixed(1)})"/>`;
  }).join('');
  return `<svg class="rose" viewBox="-80 -80 160 160" aria-hidden="true">
    <defs>
      <radialGradient id="petal-off" gradientUnits="userSpaceOnUse" cx="0" cy="-36" r="34"><stop offset="0" stop-color="#4a1622"/><stop offset=".7" stop-color="#2b0d14"/><stop offset="1" stop-color="#16060a"/></radialGradient>
      <radialGradient id="petal-on" gradientUnits="userSpaceOnUse" cx="0" cy="-62" r="36"><stop offset="0" stop-color="#ffefc4"/><stop offset=".45" stop-color="#e0a33a"/><stop offset="1" stop-color="#8a5510"/></radialGradient>
      <radialGradient id="eye-dark" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#2a3140"/><stop offset="1" stop-color="#0c0e13"/></radialGradient>
      <filter id="rose-noise"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .5 0"/></filter>
    </defs>
    <circle r="76" class="rose-rim"/>
    ${petals}
    <path class="mark" d="M0 -78 L6 -70 L0 -66 L-6 -70z"/>
    <circle r="27" class="rose-eye tone-${ui.centreTone}"/>
    <circle r="72" class="rose-grain" filter="url(#rose-noise)"/>
  </svg>`;
}

function renderBattle(g: Game, ui: BattleUi): string {
  const b = ui.b;
  const actor = currentActor(b);
  const foes = b.combatants.filter((c) => c.side === 'enemy');
  const allies = b.combatants.filter((c) => c.side === 'party');
  const skill = ui.skillId && actor ? actor.skills.find((s) => s.id === ui.skillId) : undefined;
  const targets = skill && actor ? validTargets(b, actor, skill).map((c) => c.id) : [];
  const unit = (c: (typeof b.combatants)[number]) => {
    const share = Math.max(0, c.hp / c.maxHp);
    const targetable = ui.phase === 'target' && targets.includes(c.id);
    const tag = targetable ? 'button' : 'div';
    const attrs = targetable ? ` data-h="${on(() => chooseTarget(c.id))}"` : '';
    return `<${tag} class="unit pane ${c.side === 'enemy' ? 'glass-ruby' : 'glass-clear'}${c.hp <= 0 ? ' down' : ''}${actor?.id === c.id ? ' lit' : ''}${targetable ? ' targetable' : ''}"${attrs}>
      <span class="unit-name">${esc(c.name.replace(/ \(.*\)$/, ''))}${c.boss ? ' <span class="tag">Boss</span>' : ''}</span>
      <span class="bar" style="--fill:${share.toFixed(3)}"><span></span></span>
      <span class="unit-hp">${Math.max(0, c.hp)}<span class="of">/${c.maxHp}</span>${c.side === 'party' ? ` · <span class="mana">${c.resource} ${esc(g.ctx.pack.meta.displayNames.abilityResource)}</span>` : ''}</span>
    </${tag}>`;
  };
  let commands = '';
  if (ui.phase === 'choose' && actor?.side === 'party') {
    const affordable = new Set(affordableSkills(actor).map((s) => s.id));
    commands = `<p class="turn">${esc(actor.name.replace(/ \(.*\)$/, ''))}${actor.id === 'player' ? ', your move' : '’s move'}</p>
      <div class="skills">${actor.skills
        .map((s) => `<button class="pane ${s.ability ? 'glass-violet' : 'glass-amber'} skill" ${affordable.has(s.id) ? '' : 'disabled'} data-h="${on(() => chooseSkill(s))}">
          <span class="skill-name">${esc(s.name)}</span><span class="skill-sub">${esc(skillWords(s))}${s.cost ? ` · ${s.cost} ${esc(g.ctx.pack.meta.displayNames.abilityResource)}` : ''}</span></button>`)
        .join('')}</div>
      ${b.decisive ? '' : `<button class="pane glass-clear flee" data-h="${on(() => chooseFlee())}">${ICONS.flee}<span>Try to break away</span></button>`}`;
  } else if (ui.phase === 'target') {
    commands = `<p class="turn">Choose a target for ${esc(skill?.name ?? '')}</p>
      <button class="pane glass-clear flee" data-h="${on(() => {
        ui.phase = 'choose';
        ui.skillId = undefined;
        render();
      })}">${ICONS.back}<span>Choose another skill</span></button>`;
  } else if (ui.phase === 'enemy' || ui.phase === 'strike' || ui.phase === 'run') {
    const label = { enemy: 'Tap as the light reaches the mark', strike: 'Strike as the light reaches the mark', run: 'Tap to keep your footing' }[ui.phase];
    commands = `<button class="pane glass-amber lit tap-zone" data-tap aria-label="${label}">${label}</button>`;
  } else if (ui.phase === 'over') {
    const words = { won: 'The way is clear.', lost: 'You fall.', fled: 'You broke away.', ongoing: '' }[b.outcome];
    commands = `<p class="turn">${words}</p><button class="pane glass-amber lit act" data-h="${on(() => endBattle())}">${icon('story')}<span class="act-text"><span class="act-title">Go on</span></span></button>`;
  }
  return `
  <main class="window battle">
    <section class="side foes">${foes.map(unit).join('')}</section>
    <section class="rose-wrap" data-tap>
      ${roseSvg(ui)}
      <p class="rose-text tone-${ui.centreTone}" aria-live="assertive">${esc(ui.centre)}</p>
    </section>
    <section class="side allies">${allies.map(unit).join('')}</section>
    <section class="commands">${commands}</section>
    <p class="battle-log">${esc(b.log.slice(-1)[0]?.text.trim() ?? '')}</p>
  </main>`;
}

function skillWords(s: Skill): string {
  const words: string[] = [];
  for (const e of s.effects) {
    if (e.kind === 'damage') words.push(s.target === 'all-enemies' ? 'hits all' : e.power >= 1.5 ? 'heavy blow' : 'strike');
    if (e.kind === 'heal') words.push(s.target === 'all-allies' ? 'heals all' : 'heals');
    if (e.kind === 'stun') words.push('may stun');
    if (e.kind === 'guard') words.push(s.target === 'all-allies' ? 'guards all' : 'guard');
    if (e.kind === 'weaken') words.push('weakens');
    if (e.kind === 'restore') words.push(`restores ${e.amount}`);
  }
  return words.join(', ');
}

function chooseSkill(s: Skill): void {
  if (!battle) return;
  const actor = currentActor(battle.b)!;
  const targets = validTargets(battle.b, actor, s);
  if (s.target === 'enemy' || s.target === 'ally') {
    if (targets.length === 1) return void commit({ kind: 'skill', actorId: actor.id, skillId: s.id, targetId: targets[0]!.id });
    battle.phase = 'target';
    battle.skillId = s.id;
    return render();
  }
  commit({ kind: 'skill', actorId: actor.id, skillId: s.id, targetId: null });
}

function chooseTarget(id: string): void {
  if (!battle?.skillId) return;
  const actor = currentActor(battle.b)!;
  commit({ kind: 'skill', actorId: actor.id, skillId: battle.skillId, targetId: id });
}

function chooseFlee(): void {
  if (!battle) return;
  commit({ kind: 'flee', actorId: currentActor(battle.b)!.id });
}

/** Timed choices first: a damaging skill needs a strike, fleeing needs a short chase. */
async function commit(choice: PartyChoice): Promise<void> {
  if (!battle) return;
  const ui = battle;
  if (choice.kind === 'skill') {
    const actor = combatant(ui.b, choice.actorId);
    const skillId = choice.skillId;
    const skill = actor.skills.find((x) => x.id === skillId)!;
    if (skill.effects.some((e) => e.kind === 'damage')) choice = { ...choice, strike: await playerStrike(ui, skill, choice.targetId) };
    else {
      ui.centre = '';
      ui.centreTone = 'calm';
    }
  } else {
    choice = { ...choice, escaped: await breakAway(ui) };
  }
  playerChoice(ui.b, choice);
  ui.skillId = undefined;
  ui.phase = 'choose';
  ui.light = null;
  void advanceBattle();
}

function paintPetals(p: number): void {
  const lit = Math.floor(p * PETALS);
  document.querySelectorAll('.petal').forEach((el, i) => el.classList.toggle('on', i < lit));
}

/** The party's strike: perfect is a critical hit, late or early misses. */
async function playerStrike(ui: BattleUi, skill: Skill, targetId: string | null): Promise<TapResult> {
  ui.phase = 'strike';
  ui.skillId = undefined;
  ui.centre = `${skill.name}. Strike on the mark.`;
  ui.centreTone = 'calm';
  ui.light = 0;
  render();
  const out = await timedTap({ ...strikeSpec(attackTiming(ui.b, targetId), settings.assist), lead: 450, paint: paintPetals });
  ui.light = 1;
  ui.centre = out.result === 'perfect' ? 'Critical!' : out.result === 'good' ? 'Clean hit' : !out.tapped ? 'Missed' : out.early ? 'Too early: missed' : 'Too late: missed';
  ui.centreTone = out.result === 'perfect' ? 'parried' : out.result === 'good' ? 'dodged' : 'hit';
  render();
  buzz(out.result);
  await sleep(600);
  return out.result;
}

/** Fleeing: three quick steps; land two to get away. */
async function breakAway(ui: BattleUi): Promise<boolean> {
  ui.phase = 'run';
  const timing = timingFor({ beatsDone: ui.b.beatsDone, tier: ui.b.tier });
  let passed = 0;
  for (let i = 0; i < 3; i++) {
    ui.centre = `Break away: step ${i + 1} of 3`;
    ui.centreTone = 'threat';
    ui.light = 0;
    render();
    const out = await timedTap({ ...chaseSpec(timing, settings.assist, i), lead: i === 0 ? 500 : 200, paint: paintPetals });
    if (out.result !== 'miss') passed += 1;
    ui.light = 1;
    ui.centre = out.result === 'miss' ? 'Stumble' : 'Clear';
    ui.centreTone = out.result === 'miss' ? 'hit' : 'dodged';
    render();
    buzz(out.result);
    await sleep(380);
    if (passed >= 2 || i - passed >= 1) break;
  }
  return passed >= 2;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Runs enemy turns until it is the party's turn or the Fight ends. */
async function advanceBattle(): Promise<void> {
  if (!battle || !game) return;
  const ui = battle;
  render();
  while (ui.b.outcome === 'ongoing' && !isPartyTurn(ui.b)) {
    ui.phase = 'enemy';
    const g = game;
    await enemyTurn(ui.b, g.ctx, (req, index) => defend(ui, req, index));
    ui.light = null;
    ui.tapArmed = false;
    render();
    await sleep(500);
  }
  ui.phase = ui.b.outcome === 'ongoing' ? 'choose' : 'over';
  if (ui.phase === 'over') {
    ui.centre = { won: 'Victory', lost: 'Fallen', fled: 'Escaped', ongoing: '' }[ui.b.outcome];
    ui.centreTone = ui.b.outcome === 'won' ? 'parried' : ui.b.outcome === 'lost' ? 'hit' : 'calm';
  }
  render();
}

/** One strike: the light climbs the rose; the player taps as it reaches the mark. */
async function defend(ui: BattleUi, req: DefenseRequest, index: number): Promise<DefenseResult> {
  const attacker = combatant(ui.b, req.attackerId);
  const target = combatant(ui.b, req.defenderId);
  const who = target.id === 'player' ? 'you' : target.name.replace(/ \(.*\)$/, '');
  ui.centre = req.strike === 0 ? `${attacker.name}: ${req.pattern.telegraph}. It comes for ${who}.` : 'Again!';
  ui.centreTone = 'threat';
  ui.phase = 'enemy';
  ui.light = 0;
  render();
  const out = await timedTap({
    travel: travelMs(req.pattern, req.strike, req.timing),
    window: windowMs(req.pattern, req.timing, settings.assist),
    perfectShare: req.timing.perfectShare,
    feint: feintAt(req.pattern),
    lead: index === 0 && req.strike === 0 ? 700 : 250,
    paint: paintPetals,
  });
  const result = defenseFrom(out.result);
  ui.light = 1;
  ui.centre = result === 'parried' ? 'Parried, and you strike back' : result === 'dodged' ? 'Dodged' : !out.tapped ? 'Hit' : out.early ? 'Too early: hit' : 'Too late: hit';
  ui.centreTone = result;
  render();
  buzz(out.result);
  await sleep(650);
  return result;
}

// ---------------------------------------------------------------------------
// Chases: three steps along a row of panes; land two.

const PATH_PANES = 10;

const OBSTACLES = {
  escape: ['Vault the net racks', 'Duck under the drying lines', 'Leap the gap between the stilts', 'Slide down the slick ramp', 'Shoulder through the fish market', 'Jump the broken stair'],
  pursue: ['Keep them in sight', 'Cut through the alley', 'Leap the gap between the stilts', 'Grab for their collar', 'Vault the net racks', 'Take the rooftops'],
} as const;

function renderChase(g: Game, ui: ChaseUi): string {
  const c = g.state.pendingChase;
  const escape = c?.mode !== 'pursue';
  const lit = Math.floor(ui.light * PATH_PANES);
  const lead = g.state.journal.filter((e) => e.kind !== 'system').slice(-1)[0]?.text ?? '';
  const lanterns = Array.from({ length: c?.steps ?? 3 }, (_, i) => {
    const r = ui.results[i];
    const state = r === undefined ? 'wait' : r === 'miss' ? 'fail' : 'pass';
    return `<span class="lantern pane ${state === 'pass' ? 'glass-sea lit' : state === 'fail' ? 'glass-ruby lit' : 'glass-clear'}" aria-label="Step ${i + 1}: ${state}"></span>`;
  }).join('');
  let commands = '';
  if (ui.phase === 'done') {
    commands = `<p class="turn">${esc(ui.verdict)}</p><button class="pane glass-amber lit act" data-h="${on(() => endChase())}">${icon('story')}<span class="act-text"><span class="act-title">Go on</span></span></button>`;
  } else {
    commands = `<button class="pane glass-amber lit tap-zone" data-tap aria-label="Tap as the light reaches the mark">Tap as the light reaches the mark</button>`;
  }
  return `
  <main class="window chase">
    <header class="pane glass-${escape ? 'ruby' : 'violet'} chase-head">
      <h1 class="screen-title">${escape ? 'Run!' : 'After them!'}</h1>
      <p class="chase-lead">${esc(lead)}</p>
    </header>
    <section class="chase-field" data-tap>
      <p class="chase-prompt" aria-live="assertive">${esc(ui.prompt)}</p>
      <div class="path" aria-hidden="true">${Array.from({ length: PATH_PANES }, (_, i) => `<span class="stone${i < lit ? ' on' : ''}${i === PATH_PANES - 1 ? ' goal' : ''}"></span>`).join('')}</div>
      <div class="lanterns">${lanterns}</div>
    </section>
    <section class="commands">${commands}</section>
  </main>`;
}

function paintPath(p: number): void {
  const lit = Math.floor(p * PATH_PANES);
  document.querySelectorAll('.stone').forEach((el, i) => el.classList.toggle('on', i < lit));
}

async function runChase(): Promise<void> {
  if (!game || !chase) return;
  const ui = chase;
  const c = game.state.pendingChase!;
  const timing = timingFor({ beatsDone: c.beatsDone, tier: c.tier });
  const pool = [...OBSTACLES[c.mode]];
  ui.phase = 'running';
  for (let i = 0; i < c.steps; i++) {
    ui.prompt = pool.splice((c.id.length + i * 7) % pool.length, 1)[0]!;
    ui.light = 0;
    render();
    const out = await timedTap({ ...chaseSpec(timing, settings.assist, i), lead: i === 0 ? 1100 : 350, paint: paintPath });
    ui.results.push(out.result);
    ui.light = 1;
    ui.prompt = out.result === 'miss' ? (out.early ? 'Too early: you stumble' : 'You stumble') : out.result === 'perfect' ? 'Perfect' : 'Clear';
    render();
    buzz(out.result);
    await sleep(500);
    const passed = ui.results.filter((r) => r !== 'miss').length;
    const failed = ui.results.length - passed;
    if (passed >= c.need || failed > c.steps - c.need) break;
  }
  const won = ui.results.filter((r) => r !== 'miss').length >= c.need;
  ui.phase = 'done';
  ui.prompt = '';
  ui.verdict = c.mode === 'escape' ? (won ? 'You get away.' : 'They catch you.') : won ? 'You catch them.' : 'They get away.';
  render();
}

async function endChase(): Promise<void> {
  if (!chase) return;
  const passed = chase.results.filter((r) => r !== 'miss').length;
  chase = null;
  await doAction({ type: 'resolve-chase', passed });
}

async function endBattle(): Promise<void> {
  await run(async () => {
    if (!game || !battle) return;
    const result = fightResult(battle.b);
    battle = null;
    seenJournal = game.state.journal.length;
    await game.finishFight(result);
    settle();
  });
}

// ---------------------------------------------------------------------------
// Finale and epilogue

function renderFinale(g: Game): string {
  const opts = finaleOptions(g.ctx, g.state, loadEndings(g.ctx.seed.genre));
  const last = g.state.journal.filter((e) => e.kind !== 'system').slice(-3);
  return `
  <main class="window finale" style="--tide:${(g.state.pressure / PRESSURE_MAX).toFixed(2)}">
    ${flood()}
    <header class="arch arch-tall">
      ${archSvg()}
      <div class="arch-text">
        <h1 class="region">The last window</h1>
        <p class="arch-line">${opts.automatic ? 'The battle has decided how this ends.' : 'You have earned these endings. Choose the one you can live with.'}</p>
      </div>
    </header>
    <section class="story">${last.map((e) => journalPane(e, false)).join('')}</section>
    <nav class="actions endings" aria-label="Endings">
      ${opts.endings
        .map(
          (e, i) => `<button class="pane glass-${opts.automatic || i === 0 ? 'amber lit' : i === 1 ? 'sea' : 'violet'} act ending" data-h="${on(() => doAction({ type: 'choose-ending', endingId: e.id }))}">
            <span class="act-text"><span class="act-title">${esc(e.title)}</span><span class="act-sub">${esc(opts.automatic ? 'See how it ends' : e.choice)}</span></span></button>`,
        )
        .join('')}
    </nav>
  </main>`;
}

function renderEpilogue(g: Game): string {
  const lines = composeEpilogue(g.ctx, g.state, loadEndings(g.ctx.seed.genre));
  const [title, ...rest] = lines;
  const m = computeMetrics(g.ctx.seed, g.state);
  const bad = g.state.status.kind === 'ended' && ['fallen-at-the-end', 'worn-down'].includes(g.state.status.endingId);
  return `
  <main class="window epilogue${bad ? ' bad' : ''}">
    <header class="arch arch-tall">
      ${archSvg()}
      <div class="arch-text"><h1 class="region">${esc((title ?? '').replace(/\.$/, ''))}</h1></div>
    </header>
    <section class="story epilogue-lines">
      ${rest.map((l, i) => `<p class="entry pane glass-${i === 0 ? (bad ? 'ruby' : 'sea') : 'clear'} reveal" style="--i:${i}">${esc(l)}</p>`).join('')}
      <dl class="tally pane glass-clear reveal" style="--i:${rest.length}">
        <div><dt>Seed</dt><dd>${esc(g.seedCode)}</dd></div>
        <div><dt>Played</dt><dd>${Math.round(g.state.clock.minutes)} min</dd></div>
        <div><dt>Fights won</dt><dd>${m.fightsWon} of ${m.fights}</dd></div>
        <div><dt>Clues found</dt><dd>${m.cluesKnown}</dd></div>
      </dl>
    </section>
    <nav class="actions">
      <button class="pane glass-amber lit act" data-h="${on(() => newRun(null))}">${icon('tide')}<span class="act-text"><span class="act-title">Begin a new Run</span><span class="act-sub">A different coast, a different truth</span></span></button>
      <button class="pane glass-cobalt act" data-h="${on(() => newRun(g.seedCode))}">${icon('story')}<span class="act-text"><span class="act-title">Play this seed again</span><span class="act-sub">Same world, other choices</span></span></button>
      <button class="pane glass-clear act" data-h="${on(() => go({ kind: 'title' }))}">${icon('back')}<span class="act-text"><span class="act-title">Back to the start</span></span></button>
    </nav>
  </main>`;
}

// ---------------------------------------------------------------------------
// Log, people and settings

function renderLog(g: Game, s: Extract<Screen, { kind: 'log' }>): string {
  const tab = (id: typeof s.tab, label: string) =>
    `<button class="pane ${s.tab === id ? 'glass-amber lit' : 'glass-clear'} tab" aria-pressed="${s.tab === id}" data-h="${on(() => go({ kind: 'log', tab: id }))}">${label}</button>`;
  let body = '';
  if (s.tab === 'journal') {
    body = [...g.state.journal].reverse().filter((e) => e.kind !== 'system').map((e) => journalPane(e, false)).join('');
  } else if (s.tab === 'clues') {
    const facts = g.state.knownFacts.map((id) => g.ctx.seed.facts.find((f) => f.id === id)!).filter(Boolean);
    body = facts.length
      ? facts.map((f) => `<p class="entry pane glass-${f.kind === 'truth' ? 'amber' : f.kind === 'twist' ? 'ruby' : 'violet'}">${esc(cap(f.text))}</p>`).join('')
      : `<p class="entry pane glass-clear">Nothing yet. Ask around, read what you find, and keep your eyes open.</p>`;
  } else {
    body = g.ctx.seed.npcs
      .filter((n) => g.state.visitedRegions.includes(n.homeRegionId) || g.state.npcs[n.id]!.inParty)
      .map((n) => {
        const st = g.state.npcs[n.id]!;
        const where = g.ctx.seed.regions.find((r) => r.id === st.regionId)?.name ?? '';
        const status = !st.alive ? 'Dead' : st.betrayed ? 'Turned against you' : st.inParty ? 'With you' : `${moodWords(st.trust, st.fear)} · ${where}`;
        const dismiss = st.inParty
          ? `<button class="pane glass-clear small" data-h="${on(() => doAction({ type: 'dismiss', npcId: n.id }))}">Part ways</button>`
          : '';
        return `<div class="entry pane glass-${!st.alive || st.betrayed ? 'ruby' : st.inParty ? 'amber' : 'violet'} person">
          <div><p class="person-name">${esc(n.name)}</p><p class="person-sub">${esc(cap(n.occupation))} · ${esc(status)}</p></div>${dismiss}</div>`;
      })
      .join('');
  }
  return `
  <main class="window log">
    <header class="bar-head">
      <button class="back" aria-label="Back" data-h="${on(() => settle())}">${ICONS.back}</button>
      <h1 class="screen-title">${s.tab === 'people' ? 'People' : 'The keeper’s log'}</h1>
    </header>
    <nav class="tabs">${tab('journal', 'Journal')}${tab('clues', 'Clues')}${tab('people', 'People')}</nav>
    <section class="story scroll-all">${body}</section>
  </main>`;
}

function renderSettings(s: Extract<Screen, { kind: 'settings' }>): string {
  const a = settings.ai;
  const check = (name: keyof typeof a, label: string) =>
    `<label class="check"><input type="checkbox" name="${name}" ${a[name] ? 'checked' : ''}><span>${label}</span></label>`;
  const inRun = !!game && s.back.kind !== 'title';
  return `
  <main class="window settings">
    <header class="bar-head">
      <button class="back" aria-label="Back" data-h="${on(() => go(s.back))}">${ICONS.back}</button>
      <h1 class="screen-title">Settings</h1>
    </header>
    <form class="story scroll-all settings-form" data-settings-form>
      ${inRun ? `<p class="entry pane glass-clear">Seed <strong class="mono">${esc(game!.seedCode)}</strong>. Your Run saves itself after every step.</p>` : ''}
      <fieldset class="pane glass-clear">
        <legend>Timing</legend>
        <label class="check"><input type="checkbox" name="assist" ${settings.assist ? 'checked' : ''}><span>Wider timing for every tap: dodge, parry, strike and chase</span></label>
      </fieldset>
      <fieldset class="pane glass-clear">
        <legend>The world</legend>
        <label class="check"><input type="radio" name="view" value="roam" ${settings.view === 'roam' ? 'checked' : ''}><span>Walk the village in 3D</span></label>
        <label class="check"><input type="radio" name="view" value="classic" ${settings.view === 'classic' ? 'checked' : ''}><span>Read it as a window of panes</span></label>
        ${RoamScene.supported() ? '' : '<p class="hint">This browser cannot draw 3D, so the window of panes is shown.</p>'}
      </fieldset>
      <fieldset class="pane glass-clear">
        <legend>Your AI model</legend>
        <p class="hint">Optional. Any provider with an OpenAI-style chat API. The key stays in this browser and is sent only to the address below. Without it, the rules and written lines tell the story.</p>
        <label class="field"><span>API address</span><input name="baseUrl" value="${esc(a.baseUrl)}" placeholder="https://api.deepseek.com/v1" inputmode="url" autocomplete="off" spellcheck="false"></label>
        <label class="field"><span>Model</span><input name="model" value="${esc(a.model)}" placeholder="deepseek-chat" autocomplete="off" spellcheck="false"></label>
        <label class="field"><span>API key</span><input name="apiKey" type="password" value="${esc(a.apiKey)}" autocomplete="off" spellcheck="false"></label>
        ${check('jsonMode', 'Ask for JSON replies (turn off if the provider refuses)')}
        ${check('useForDirector', 'Let it direct the story')}
        ${check('useForDialogue', 'Let it voice the people you meet')}
        ${check('useForFlavor', 'Let it write each new coast')}
        <div class="row">
          <button type="button" class="pane glass-cobalt small" data-h="${on(() => checkModel())}">Test the connection</button>
        </div>
        ${s.note ? `<p class="hint note" role="status">${esc(s.note)}</p>` : ''}
      </fieldset>
      <div class="row">
        <button type="submit" class="pane glass-amber lit small">Save settings</button>
        ${inRun ? `<button type="button" class="pane glass-ruby small" data-h="${on(() => abandon())}">Abandon this Run</button>` : ''}
      </div>
    </form>
  </main>`;
}

function readSettingsForm(): Settings {
  const form = document.querySelector<HTMLFormElement>('[data-settings-form]');
  if (!form) return settings;
  const f = new FormData(form);
  const str = (k: string) => String(f.get(k) ?? '').trim();
  return {
    assist: f.get('assist') === 'on',
    view: f.get('view') === 'classic' ? 'classic' : 'roam',
    ai: {
      baseUrl: str('baseUrl'),
      model: str('model'),
      apiKey: str('apiKey'),
      jsonMode: f.get('jsonMode') === 'on',
      useForDirector: f.get('useForDirector') === 'on',
      useForDialogue: f.get('useForDialogue') === 'on',
      useForFlavor: f.get('useForFlavor') === 'on',
    },
  };
}

async function checkModel(): Promise<void> {
  if (screen.kind !== 'settings') return;
  const candidate = readSettingsForm();
  const back = screen.back;
  await run(async () => {
    const note = await testConnection(candidate);
    settings = candidate;
    go({ kind: 'settings', back, note });
  }, 'Calling your model…');
}

function abandon(): void {
  if (!confirm('Abandon this Run? It cannot be resumed.')) return;
  clearSave();
  game = null;
  go({ kind: 'title' });
}

app.addEventListener('submit', (e) => {
  const form = e.target as HTMLFormElement;
  e.preventDefault();
  if (form.matches('[data-seed-form]')) {
    const code = String(new FormData(form).get('seed') ?? '').trim();
    if (!/^[A-Za-z]{2}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}$/.test(code)) return go({ kind: 'title', error: 'A seed code looks like DF-7K3M-Q9PX.' });
    void newRun(code);
  }
  if (form.matches('[data-settings-form]') && screen.kind === 'settings') {
    settings = readSettingsForm();
    saveSettings(settings);
    game?.updateSettings(settings);
    go({ kind: 'settings', back: screen.back, note: 'Saved.' });
  }
});

// ---------------------------------------------------------------------------

function render(): void {
  handlers.clear();
  let html = '';
  switch (screen.kind) {
    case 'title':
      html = renderTitle(screen);
      break;
    case 'world':
      html = game ? (useRoam() ? renderRoam(game) : renderWorld(game)) : renderTitle({ kind: 'title' });
      break;
    case 'talk':
      html = game ? renderTalk(game, screen) : '';
      break;
    case 'chase':
      html = game && chase ? renderChase(game, chase) : '';
      break;
    case 'battle':
      html = game && battle ? renderBattle(game, battle) : '';
      break;
    case 'finale':
      html = game ? renderFinale(game) : '';
      break;
    case 'epilogue':
      html = game ? renderEpilogue(game) : '';
      break;
    case 'log':
      html = game ? renderLog(game, screen) : '';
      break;
    case 'settings':
      html = renderSettings(screen);
      break;
  }
  app.innerHTML = html;
  app.dataset.screen = screen.kind;
  // The village stays on the stage under the world and under a conversation.
  const roam = !!game && useRoam() && (screen.kind === 'world' || screen.kind === 'talk');
  if (roam) document.body.dataset.view = 'roam';
  else delete document.body.dataset.view;
  if (roam && screen.kind === 'world') mountRoam(game!);
  else if (!roam || screen.kind === 'talk') unmountRoam();
  if (roam && screen.kind === 'talk') roamScene?.start();
  for (const el of app.querySelectorAll<HTMLElement>('[data-scroll-end]')) el.scrollTop = el.scrollHeight;
  if (screen.kind === 'world' || screen.kind === 'talk') app.querySelector<HTMLElement>('.actions')?.scrollTo({ top: 0 });
}

if (reducedMotion()) document.documentElement.classList.add('still');
render();
