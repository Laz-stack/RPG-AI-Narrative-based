# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + TypeScript single-page app, no framework, reusing the engine in `src/engine` unchanged. Deployed as a static site on GitHub Pages from this public repository. Chosen by the author: GitHub Pages hosting; AI keys pasted into an in-page settings screen and kept in the browser.

## Users

One player: the author, playing alone on an Android phone (portrait, one hand, short sessions) and sometimes an Android tablet. They built the game for themselves and will play it once it is finished.

## Product Purpose

Hollowtide is a seeded narrative RPG with an AI game master. A Seed code produces a complete Run (genre, hidden truth, cast, map details, ending options); a Live Director adjusts the story during play using only Events the engine knows how to run. A Run takes 30 to 45 minutes and has 8 to 10 Fights. This web page is the first playable client: the Step 1 prototype made playable on a phone before the 3D game (Step 2) exists. Success means the author can play full Runs on the phone and judge whether different seeds and choices really feel different.

## Positioning

Every Run is different but always solvable: code builds and validates the world, the AI only picks from known Events and phrases dialogue, and NPCs can never reveal facts they do not know. Combat is turn-based with timed dodge and parry, so the player's reflexes matter inside a menu-driven battle.

## Operating Context

- Played in portrait on a phone, thumbs only; tablet is secondary.
- Text-and-choices exploration: Regions, Routes, chests, Encounters, NPC conversations, a journal of clues.
- Battles: pick skills and targets on your turn; on enemy turns, tap in a timing window to dodge or parry.
- Finale: choose among 2 or 3 earned Endings, then read the epilogue.
- Autosave on every Story tick; resume where you left off. Seed codes look like `DF-XXXX-XXXX`.

## Capabilities and Constraints

- Only the dark fantasy genre pack exists; sci-fi and noir are planned.
- AI is optional: with no key, the fake model and rule Director play the whole game. A real key (DeepSeek, GLM or MiMo, OpenAI-compatible) is pasted by the player and stored only in that browser. Providers that block browser requests fall back to rules.
- No server, no accounts. Saves live in browser storage.
- Terms come from CONTEXT.md (Run, Seed code, Beat, Route, Region, Lock, Encounter, Fight, Defense result, Ending, Pressure clock).

## Brand Commitments

- Name: Hollowtide. Dark fantasy on a drowning coast: the Hollow Tide, ward-stones, chapels, smugglers, a sea that sings.
- Voice: plain, grounded English; short sentences; no modern slang (the genre pack's banned-word list applies).

## Evidence on Hand

All story content is authored data in `content/`. No art, illustrations, music or logos exist yet; do not invent them as if they were real assets.

## Product Principles

1. The player always has a way forward; the interface never hides the next possible action.
2. Code decides, the AI decorates: the screen shows outcomes the engine already settled.
3. Battles must feel physical on a touchscreen: timing taps are the skill expression.
4. Short sessions: any screen can be left and resumed without losing progress.

## Accessibility & Inclusion

Readable text at phone size in dim light, large touch targets for thumbs, and an assist option for the timing windows (already in the combat rules).
