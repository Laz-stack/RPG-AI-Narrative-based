/** Hand-authored line icons, one stroke weight, drawn like leading in glass. */
const wrap = (body: string) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  /** Fight: a short blade. */
  fight: wrap('<path d="M5 19l3-3M7 14l3 3M9.5 15.5L19 6V4h-2l-9.5 9.5"/>'),
  /** Talk: two facing speech marks. */
  talk: wrap('<path d="M4 6h11v7H9l-3 3v-3H4z"/><path d="M15 9h5v7h-2v3l-3-3h-4v-1"/>'),
  /** Sneak: a lidded eye looking down. */
  sneak: wrap('<path d="M3 12c3-4 15-4 18 0"/><path d="M3 12c3 3 15 3 18 0"/><path d="M12 12.5v.01"/><path d="M5 9l-1-2M19 9l1-2M12 7.5V5"/>'),
  /** Steal: an open hand. */
  steal: wrap('<path d="M7 12V6.5a1.5 1.5 0 013 0V11"/><path d="M10 10V5a1.5 1.5 0 013 0v6"/><path d="M13 10.5V6.5a1.5 1.5 0 013 0V13"/><path d="M7 11.5L5.6 10a1.5 1.5 0 00-2.2 2l3.6 4.6A5 5 0 0011 19h2a5 5 0 005-5V9.5a1.5 1.5 0 00-3 0"/>'),
  /** Read: an open book. */
  read: wrap('<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5"/><path d="M12 6.5C14 5 17 4.5 20 5v13c-3-.5-6 0-8 1.5z"/>'),
  /** Chest: a strongbox. */
  chest: wrap('<path d="M4 10h16v9H4z"/><path d="M4 10c0-3 2-5 8-5s8 2 8 5"/><path d="M11 13h2v3h-2z"/>'),
  /** Travel: a pointed doorway. */
  travel: wrap('<path d="M6 20V10a6 6 0 0112 0v10"/><path d="M4 20h16"/><path d="M12 13v4M10.5 15.5L12 17l1.5-1.5"/>'),
  /** Rest: a crescent over still water. */
  rest: wrap('<path d="M13 3.5a6 6 0 106.5 8.5A5 5 0 0113 3.5z"/><path d="M4 18c2 1.2 4 1.2 6 0s4-1.2 6 0 3 .8 4 .4"/>'),
  /** Person: a hooded figure. */
  person: wrap('<path d="M12 4a3.5 3.5 0 013.5 3.5V10a3.5 3.5 0 01-7 0V7.5A3.5 3.5 0 0112 4z"/><path d="M5 20c.5-4 3.3-6 7-6s6.5 2 7 6"/>'),
  /** Recruit: a figure with a plus. */
  recruit: wrap('<path d="M10 5a3 3 0 013 3v2a3 3 0 01-6 0V8a3 3 0 013-3z"/><path d="M4 20c.4-3.5 2.8-5.5 6-5.5 1.5 0 2.8.4 3.8 1.2"/><path d="M18 13v6M15 16h6"/>'),
  /** Log: a bound ledger. */
  log: wrap('<path d="M6 4h11a1 1 0 011 1v15H7a2 2 0 01-2-2V5a1 1 0 011-1z"/><path d="M5 18a2 2 0 012-2h11"/><path d="M9 8h6M9 11h4"/>'),
  /** Menu: three leaded bars. */
  menu: wrap('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  /** Back: a turning arrow. */
  back: wrap('<path d="M10 6l-6 6 6 6"/><path d="M4 12h11a5 5 0 015 5v1"/>'),
  /** Flee: footsteps away. */
  flee: wrap('<path d="M7 16c-1.5 0-2.5-1.2-2.5-3S6 9 7.5 9 9.5 11 9 13s-.5 3-2 3z"/><path d="M15 11c-1.5 0-2.5-1.2-2.5-3S14 4 15.5 4 17.5 6 17 8s-.5 3-2 3z"/><path d="M6 19h3M14 14h3"/>'),
  /** Lock: a padlock. */
  lock: wrap('<path d="M6 11h12v9H6z"/><path d="M8.5 11V8a3.5 3.5 0 017 0v3"/><path d="M12 14.5v2"/>'),
  /** Favor: a hand over the heart. */
  favor: wrap('<path d="M12 19s-7-4.4-7-9.2A3.8 3.8 0 0112 7.5a3.8 3.8 0 017 2.3C19 14.6 12 19 12 19z"/>'),
  /** Story: a candle. */
  story: wrap('<path d="M10 10h4v10h-4z"/><path d="M12 3c1.5 2 2 3 2 4a2 2 0 01-4 0c0-1 .5-2 2-4z"/><path d="M8 20h8"/>'),
  /** Tide: three waves. */
  tide: wrap('<path d="M3 8c2 1.3 4 1.3 6 0s4-1.3 6 0 4 1.3 6 0"/><path d="M3 13c2 1.3 4 1.3 6 0s4-1.3 6 0 4 1.3 6 0"/><path d="M3 18c2 1.3 4 1.3 6 0s4-1.3 6 0 4 1.3 6 0"/>'),
} as const;

export type IconName = keyof typeof ICONS;
