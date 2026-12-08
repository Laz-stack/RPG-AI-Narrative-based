# Spec: AI-Narrative 3D JRPG (working title)

Status: design agreed in conversation, not yet built. Source: `3D_Narrative_RPG_Design_Doc.pdf` (Hollowtide design doc) plus the decisions below, which supersede the PDF where they differ.

## What it is

A personal single-player 3D game for the author's own use. A seed code produces a complete run: genre, hidden truth, cast, map details and ending options. An AI director then adjusts the story as the run goes, using only events the game already knows how to run. Online only, using the author's own API key.

Primary devices: Android phone and Android tablet, landscape, touch controls.

## Run shape

- 30 to 45 minutes per run, with 8 to 10 fights.
- The seed is a **recipe**: it picks from hand-authored tables, so the same seed gives the same structure. The AI's flavor text is cached per seed.
- The Final Beat is shown at the start. The Truth and Antagonist are hidden.
- The finale is a battle, a hard-choice scene, or a battle followed by a choice.
- A battle finale also has a no-combat route that needs preparation (for example an ally's trust or a key item). If the player has prepared, the finale becomes a choice scene and skips the fight. If not, the battle is unavoidable.
- About 6 endings. The playthrough narrows which are available, and the last-scene choice picks among them.
- A defeat in an ordinary fight is a setback (lose an item or trust, and the pressure clock advances). Losing the final fight, or repeated defeats, leads to a bad ending.
- One autosave per story tick. One save slot per run and no manual reloading, so choices stay permanent.

## World

- Semi-open world with locked areas, 3 to 4 regions assembled from a modular kit.
- The seed varies layout details, chest positions, scenery and enemy spawn points.
- Locks open through story progress, an item, or NPC trust. Each lock has at least two ways to open.
- Enemies are visible on the map. The player can fight, sneak past, or talk through.

## Genres (3)

- Dark fantasy (built first), sci-fi, noir.
- The core gameplay is the same in every genre. Each genre adds a themed asset pack, flavor text, and its own names for the ability slot (spell, gadget, trick) and the pressure clock.
- Sci-fi has no magic: the ability slot is reskinned, not removed.
- Assets: a shared base plus a small pack per genre. Free low-poly packs in the grey-box stage.

## Combat

- Turn-based, with a real-time dodge and parry layer on enemy attacks.
- The layer is added later. The core is built first in the console and takes a "defense result" (hit, dodged, parried) as input.
- Enemy attacks are built from 5 or 6 reusable timing patterns, with timing windows in a config file. An assist option widens or automates defense.
- Party: the player plus up to 2 NPC companions from the seed's cast.
- Classes come from the seed (a per-genre list of about 4 or 5, no duplicates in a party). Companions have different skills from the player.
- Each character has HP, one ability resource and 4 skills. Each genre has 3 or 4 enemy types.
- Fights run 1 to 3 minutes.
- Every Beat except the Final Beat is solvable without combat, and a battle Final Beat has the prepared no-combat route above. Some other story fights are required.
- A Companion can betray the player, either by leaving to aid the Antagonist unseen or by turning on the player in a Fight. A betrayer may reveal a hidden true form with a different Class (for example a priest who is really a demon).
- The Live Director aims for 8 to 10 fights per run by adding encounters when too few have happened.

## Story engine

- **Run Seed:** Final Beat, Truth, Antagonist, 3 to 4 factions, 6 to 8 NPCs, 4 to 5 beats (each with 3 or more routes) and a twist. Code validates it with a schema check, a solvability check and a tone filter, and falls back to a hand-written seed if generation fails.
- **Live Director:** wakes on story ticks (a beat completes, a key NPC dies or changes sides, a new region is entered, in-game days pass). Picks from a library of about 25 to 30 genre-neutral events with genre flavor. Code validates and plays each one.
- **Pacing:** no two major events within a cool-down. Stalling raises pressure. Struggling lowers it. A missed beat returns in a harder form, never as a dead end.
- **NPCs:** a data record (want, fear, secret, trust and fear scores, known facts, memory, agenda). An NPC cannot reveal a fact outside its list. Dialogue may propose changes and code approves or rejects them.
- **Dialogue:** pre-written choice templates with live AI replies for key NPCs. Minor NPCs use templated lines. Failed or slow calls fall back to pre-written text.
- **State:** one state file is the single source of truth. The AI proposes and code decides.
- **Invariants:** at least one route to the Final Beat always exists, even if any single Key NPC dies or betrays. The AI only chooses from the event library and never invents mechanics.

## Tech

- Client: three.js in the browser, installable to the home screen. Low-poly, few draw calls, tested on the real phone from the first greybox.
- Server: a small hosted server holding the API key, reachable from the phone. Requests structured JSON, validates it, retries once, caches results.
- The story engine is plain TypeScript and JSON with no 3D calls, so the client can be swapped (for example to Godot) later.
- Models: a stronger model for seed flavor, Director and key NPC dialogue, and a cheaper one for minor lines. The author may use GLM, MiMo or DeepSeek. The provider and model name are settings behind an adapter.
- Model comparison harness: run the same 50 seeds per model and measure valid-JSON rate, latency, tokens and dialogue quality.

## Scope

In: shareable seed code, about 6 endings, light combat, the dodge and parry layer.

Out for now: Echoes (metaprogression), player origins, 12+ endings, climbing and mounts, custom art.

## Prototype steps

1. Console only: seed generator, validator, Live Director and the turn-based combat core in dark fantasy. Run 1,000 seeds through the solvability check.
2. Greybox 3D: exploration, talking and fights in one region.
3. Add the dodge and parry layer.
4. One full run. Play it three times and check whether the runs really differ.
5. Add sci-fi, which tests whether the genre swap works.

## Open items

- Choice of three.js versus another client engine is not final.
- Final model choice is decided by the comparison harness.
- Working title is not chosen.
