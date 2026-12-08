# Open questions and assumptions found while building

Things the spec did not settle. For each I picked the safest option and kept going. Change any of them and I'll adjust.

## M1 and M2

1. **Content volume.** The plan said 20 to 30 entries per table. The first dark fantasy pack has 5 to 10 per table (8 truths, 6 antagonists, 10 Beat templates, 6 twists). That is enough to test the engine; the variety report from `npm run check-seeds` shows how evenly it spreads. Widening the tables is pure content work and can happen any time.
2. **Enemy types.** The spec says 3 or 4 per genre. I made 4 ordinary types plus 1 elite (Abyssal Knight) that only appears in the deep Region, so the last area feels different.
3. **The Antagonist** lives openly in the hub under a public face (for example "a beloved priest") and no Route asks you to kill them before the Final Beat.
4. **The fallback seed** (`content/dark-fantasy/fallback-seed.json`) is generated from the code `DF-FA11-BACK` and then checked by hand and by the validator, not typed out by hand. It only loads if a code fails five generation attempts, which has not happened in 1,000 seeds.
5. **Map shape.** 3 or 4 Regions: the hub (depth 0), one or two Regions around it (depth 1), and the deep Region (depth 2) where the Final Beat happens. Every Region except the hub has a Lock. The first Beat always happens in the hub.
6. **Allies are won through a favor.** Each Key NPC (except the Antagonist) has one favor Route; doing it makes them trust you. Favors are never fights, so an ally is always reachable without combat.
7. **"Fragile" check.** Losing any one Key NPC at any time must still leave a way to the Final Beat. A fight Route counts for this check, so a pacifist Run can still be blocked by a death (only the no-death pacifist path is guaranteed).
