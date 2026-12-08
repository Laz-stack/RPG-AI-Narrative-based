# Build progress: Step 1 console prototype

Plan: `docs/PLAN-step1-console-prototype.md`. Open design questions found while building: `docs/QUESTIONS.md`.

| Milestone | Status | Notes |
|---|---|---|
| M0 Skeleton | done | TypeScript, Vitest, tsx, zod. Seeded Rng with forks, seed code format `DF-XXXX-XXXX`. |
| M1 Seed generator | done | Dark fantasy pack: 5 objectives, 8 truths, 6 antagonists, 6 factions, 8 archetypes, 8 regions, 5 lock types, 10 beat templates, 6 twists, 5 playable + 5 enemy classes, 5 enemy types. `npm run seed -- <code>` prints a full spoiler summary. |
| M2 Validation and solvability | done | Schema, references, structure rules, tone filter, solvability (plain, every single Key NPC lost, and pacifist). `npm run check-seeds` runs 1,000 seeds: 100% valid on first try. Fallback seed `DF-FA11-BACK`. |
| M3 World state, Events, Director | not started | |
| M4 Combat core | not started | |
| M5 Run ledger and Endings | not started | |
| M6 NPC dialogue | not started | |
| M7 AI adapter and model harness | not started | Fake model only until an API key is provided. |
