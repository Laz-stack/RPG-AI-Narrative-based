# Build plan: Step 1, console prototype (dark fantasy)

Status: proposed, awaiting review. Nothing in this plan has been built.
Terms follow `CONTEXT.md`. Design decisions follow `docs/SPEC.md`.

## Goal

Prove the story engine works with no 3D at all: a Seed code produces a valid Run Seed, a Live Director plays a Run through a text console, turn-based Fights resolve, and a Run reaches an Ending. The answer we want at the end is whether runs from different Seed codes actually feel different.

## Out of scope

Any 3D, touch controls, the dodge and parry timing layer (the combat core takes a Defense result as an input and simulates it), sci-fi and noir, Echoes, player origins.

## Technology

- TypeScript on Node, tests with Vitest.
- The engine is pure logic with no I/O and no 3D calls, so it can be reused by the browser client later.
- A seeded random number generator, so every random choice is reproducible from the Seed code.
- Content is plain data files (JSON) under `content/dark-fantasy/`.
- AI calls sit behind one small adapter. Provider and model name are settings.

## Proposed layout

```
content/dark-fantasy/    tables, classes, enemies, event library, templates
src/engine/              rng, seed, validate, world, director, events, npc, combat, endings
src/ai/                  adapter, prompts, fallback lines
src/cli/                 console play loop
tools/                   seed batch check, combat bot, model comparison harness
tests/
```

## Milestones

Each milestone ends with passing tests and something you can run. We stop and review after M2, M5 and M8.

**M0. Skeleton.** Project setup, test runner, seeded random number generator, one smoke test.

**M1. Seed generator.** Seed code in, Run Seed out, picked from authored tables.
- Needs the dark fantasy tables: Truths, Antagonist types, Factions, Archetype slots, Key NPC secrets, Beats with Routes, Twists, Regions, Locks.
- Done when: the same Seed code always gives an identical Run Seed, and different codes give visibly different ones.

**M2. Validation and solvability.** Schema check, tone filter, and the solvability check on the Beat and Lock graph.
- The check must hold if any single Key NPC dies or betrays.
- A battle Final Beat must have its prepared no-combat Route.
- Every Lock has at least two Routes, and every Beat at least three.
- Done when: 1,000 Seed codes run in one batch with zero unsolvable Run Seeds, and a deliberately broken seed is caught. Review point.

**M3. World state, Events and the Director.**
- World state as the single source of truth, with the Pressure clock.
- First 12 Events, growing to about 25 to 30. Each has genre-neutral logic and a flavor slot.
- A rule-based Director first (cool-down, stalling raises pressure, struggling lowers it, a missed Beat returns harder), with the AI Director swapped in only at M7.
- Done when: a scripted bot "player" runs a Run and the Director's choices obey every pacing rule.

**M4. Combat core.**
- Classes (4 or 5), skills (4 each), enemy types (3 or 4), the 5 or 6 Attack patterns, party of up to three.
- Defense result is an input, simulated in the console.
- A combat bot plays Fights to find balance problems.
- Done when: Fights last about 1 to 3 minutes of real play, and a Run holds 8 to 10 Fights under the Director's pacing. Review point after M5.

**M5. Run ledger and Endings.**
- The ledger tracks Approaches, deaths and trust.
- Endings come from the ledger, then the last-scene choice (about 6 Endings).
- Finale types, including the preparation route, and Betrayal with True form.
- Setbacks for lost ordinary Fights, bad Ending for a lost finale or repeated defeats.
- Done when: bots with different play styles reach at least 4 different Endings across 100 seeds. Review point.

**M6. NPC dialogue.**
- NPC records, memory, and the known-facts rule.
- Choice templates, with the AI writing the reply, and pre-written fallback lines.
- Dialogue may propose changes ("trust +1", "reveal clue X") that code approves or rejects.
- Done when: tests show an NPC never reveals a fact outside its known facts, even with an adversarial prompt.

**M7. AI adapter and model harness.**
- One adapter for providers that follow the chat-completions format, with schema validation and one retry.
- The harness runs the same 50 seeds through each candidate model (for example GLM, MiMo, DeepSeek) and reports valid-JSON rate, latency, tokens per Run and a dialogue sample for reading.
- Plug the AI into the Director and NPC replies.
- Done when: a full Run plays with live AI, and the harness produces a comparison table.

**M8. Console play loop and replay test.**
- A text interface to play one Run from start to Ending, with autosave on each Story tick.
- Play the same Seed code three times with different choices, and three different Seed codes.
- Done when: you can say whether the runs really differ. Review point and decision on whether to start Step 2.

## Test strategy

- Determinism: same Seed code, same Run Seed, byte for byte.
- Invariants checked on every seed in a batch: solvability, Lock and Beat Route counts, single-NPC-death and betrayal survival.
- Director rules tested as plain unit tests.
- The AI is never needed in tests: a fake adapter returns fixed replies, plus malformed ones to test the retry and fallback.

## Content to author

About 20 to 30 table entries per category, 25 to 30 Events, 4 or 5 Classes with 4 skills each, 3 or 4 enemy types, 6 Endings, and choice templates. I'd draft all of it as data for you to read and cut. This is the largest piece of work in Step 1.

## Risks

- **Content volume:** thin tables make seeds feel samey. Mitigation: author breadth first, and let the harness show repetition.
- **Solvability check complexity:** keep it a simple graph reachability test, and test it by trying to break it.
- **Fights run long:** the combat bot reports Fight length early, before any content is added.
- **AI output quality:** structure never depends on it, so a bad reply costs flavor, not a broken Run.

## Decisions I need before starting

1. TypeScript on Node with Vitest, as above. Do you accept it?
2. Do I draft the dark fantasy content tables (as data for you to review), or do you want to write the setting details yourself?
3. Which provider do you want to try first at M7, and do you already have an API key ready?
