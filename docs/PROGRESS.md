# Build progress: Step 1 console prototype

Plan: `docs/PLAN-step1-console-prototype.md`. Open design questions found while building: `docs/QUESTIONS.md`.

| Milestone | Status | Notes |
|---|---|---|
| M0 Skeleton | done | TypeScript, Vitest, tsx, zod. Seeded Rng with forks, seed code format `DF-XXXX-XXXX`. |
| M1 Seed generator | done | Dark fantasy pack: 5 objectives, 8 truths, 6 antagonists, 6 factions, 8 archetypes, 8 regions, 5 lock types, 10 beat templates, 6 twists, 5 playable + 5 enemy classes, 5 enemy types. `npm run seed -- <code>` prints a full spoiler summary. |
| M2 Validation and solvability | done | Schema, references, structure rules, tone filter, solvability (plain, every single Key NPC lost, and pacifist). `npm run check-seeds` runs 1,000 seeds: 100% valid on first try. Fallback seed `DF-FA11-BACK`. |
| M3 World state, Events, Director | done | World state (plain JSON), 8 player actions, 27 Events (genre-neutral logic + dark fantasy flavor), rule-based Live Director with cool-down, stalling, struggling and Fight-target rules, validated plans, and recovery Routes so a Run is never a dead end. Bots in 5 styles (`npm run sim`). With stub Fights: 0 stuck Runs in 200, ~44 min average. |
| M4 Combat core | done | Turn-based battles: speed order, 4 skills per Class, guard, weaken, stun, heal; enemy attacks use the 6 Attack patterns and every strike takes a Defense result (hit, dodged, parried; parry counters). Simulated Defense with a skill level and an assist option. Bosses for the finale and Betrayal. `npm run combat-bot` sweeps balance. Fights last 1 to 4 minutes; with real combat, bots average 7 to 12 Fights and about 42 minutes per Run. |
| M5 Run ledger and Endings | done | 6 good + 2 bad Endings (`content/dark-fantasy/endings.json`). The ledger (deaths, pressure, fights vs words, companions, clues, how the Final Beat was reached, the objective) decides which 2 or 3 are offered; the last scene picks one (`choose-ending`), a pure battle finale picks automatically. Epilogue = Ending text + method line + cost lines. Across 100 seeds × 5 bot styles all 8 Endings appear. |
| M6 NPC dialogue | not started | |
| M7 AI adapter and model harness | not started | Fake model only until an API key is provided. |
