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
| M6 NPC dialogue | done | `src/engine/dialogue/`. Six choice templates (ask what they heard, ask their secret, ask about a clue you know, appeal to their want, reassure, threaten). Code decides every outcome from trust and fear; the AI writer only phrases the line and may propose trust ±1 or sharing one offered fact, which code reviews. Known-facts rule: prompts hold only facts the NPC may say now (tested on every exchange across 15 seeds × 4 trust states), proposals for anything else are rejected, and lines hinting at forbidden facts are swapped for pre-written ones. 14 adversarial tests (blurting the Truth, spilling secrets, oversized trust jumps, malformed JSON, thrown errors, banned words). |
| M7 AI adapter and model harness | done (fake model) | `src/engine/ai/`. One client for OpenAI-style chat-completions providers (timeout, JSON mode, usage), structured calls with schema checks and one retry that tells the model what was wrong, and three roles, each with a fallback: the AI Director (candidates only; rules take over on failure), NPC lines (through the M6 checks) and seed flavor (template text wherever the model slips). A fake model with good, sloppy and slow profiles. `npm run harness` runs 50 seeds per model; with the fake models every Run ends, 99% / 82% / 87% of replies are valid first try, 1 to 2% fall back, about 9,000 tokens per Run. Not yet run against a real model: no API key was used. |
| M8 Web client (phone) | done (rules + fake-tested) | `web/`, Vite single page; the engine runs unchanged in the browser (content JSON is bundled). Screens: title, world (story, here, roads, enemies), talk, battle with the rose-window timing tap (12 petals light toward the mark; tap in the middle third to parry, in the window to dodge), finale, epilogue, log (journal, clues, people), settings. Saves to the browser after every step. AI: paste an OpenAI-compatible base URL, model and key in Settings; the key stays in that browser and calls go straight to the provider. `npm run web:dev` / `web:build`. Deployed by `.github/workflows/pages.yml`. |

## Trying a real model (after M7)

1. Copy `ai-settings.example.json` to `ai-settings.json` (it is git-ignored) and check each model's base URL and model name against the provider's docs. The MiMo entry is a placeholder.
2. Put the key in the environment variable the model names (for example `DEEPSEEK_API_KEY`). Keys never go in the file. In a Claude cloud session, add it as an environment secret instead of pasting it in chat.
3. Run `npm run harness -- --models deepseek,glm --seeds 10` for a first look, then 50 seeds for the comparison table. Reports are saved in `reports/`.
4. Set `roles` in `ai-settings.json` to pick the model for the Director, NPC lines and seed flavor ("none" means rules and templates only).

## Playing on a phone (M8)

1. In the GitHub repo: Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. The workflow deploys on pushes to `main` and to `claude/serene-dirac-evvnug`. For the branch, allow it under Settings → Environments → github-pages → Deployment branches (or merge to `main`).
3. Open `https://laz-stack.github.io/RPG-AI-Narrative-based/` on the phone. Add it to the home screen for a full-screen window.
4. Optional AI: Menu → Settings, paste base URL, model and key, then "Test connection". Without one, the rules tell the story.
