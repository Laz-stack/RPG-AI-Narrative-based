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

## M3

8. **Story ticks.** I added "a Fight was lost" to the spec's list of ticks (Beat done, Key NPC dies or changes sides, new Region, days pass), so the Director notices struggling at once instead of a day later.
9. **Enemies block a Region.** While an active Encounter is where you stand, you must fight, sneak past or talk past it before using Routes or chests there. This is what makes Encounters matter in a text prototype. At most one Encounter is active per Region.
10. **Time.** Minutes per action are estimates (route 1.75, travel 0.9, chest 0.5, Fight 2 to 3). One in-game day passes every 6 real minutes, or when you rest. These will need re-tuning once real 3D walking exists.
11. **Pressure clock** runs 0 to 10. At 10 the threat "breaks": a flag is set, enemies get one tier stronger and a large Encounter appears. It is not a game over.
12. **Three lost Fights** end the Run with a bad Ending ("worn down"); losing the final battle also does ("fallen at the end"). Other losses are Setbacks: pressure +1, a Companion's trust -1, and you fall back one Region.
13. **Betrayal timing.** The twist fires once the player is about 60% through the ordinary Beats. A "none" twist (the mentor caused it) only reveals the fact and costs some trust; "leave" removes the NPC and raises pressure; "fight" starts a Fight against their Class or True form.
14. **Rest** fully heals the party but costs a day and +1 pressure, so it's a real choice.

## M4

15. **Levels.** No experience points: the party gains a level for each completed Beat (more HP and attack). Companions who join late join at the current level.
16. **Enemy count follows the party.** Story and ambush Fights bring about one enemy per party member, so a lone hero is not swamped early. Placed Encounters keep their seeded size.
17. **Bosses.** The Antagonist (finale) and a betrayer bring one guard per Companion. Boss health also scales with party size, so a lone hero can still win (about 1 in 3 at average timing skill, against about 2 in 3 with a full party).
18. **Timing skill matters a lot.** With simulated dodging and parrying, the final battle is won about 45% of the time at poor timing, 67% at average and 93% at good timing. The assist option adds 0.3 to timing skill. Tell me if bosses should be easier.
19. **HP carries between Fights.** After a won Fight, anyone knocked out gets back up at 25% HP. Rest restores everything (2 minutes, 1 day, +1 pressure).

## M5

20. **Ending set.** Six good Endings: The Tide Turned (clean: no deaths, pressure stayed under 8, 2+ allies), The Quiet Pact (finale won without the battle, or mostly words, or a bargain objective), The Drowned Crown (claim objective, or a combat-heavy run that beat the Antagonist), The Last Ships (escape objective, or pressure reached 8, or the threat broke), The Price Paid (3+ clues known), and Salt in the Wound (always available). Bad: Fallen at the End, Worn Down. At most 3 are offered, best first; there are always at least 2 to choose from.
21. **Battle finales.** When the seed's finale type is "battle" and you won it in battle, the top Ending is chosen for you. A "battle then choice" finale still lets you choose after winning.
22. **Fighter bots lose the final battle about 1 in 4 times** (Fallen at the End), the other styles rarely do because they reach the finale another way. That matches note 18; tell me if the last battle should be easier.

## M6

23. **Dialogue is not an action bots take.** Talking is a separate step (`talk()`), because the AI reply is async. Bots don't talk yet, so simulated Runs learn clues only from Routes and Events. The console loop (M8) will offer it.
24. **Who says what.** Rumors need trust 1 or fear 2; an NPC's own secret needs trust 4 or fear 4. The Truth and the twist are never told in dialogue; the story reveals them. At trust 2+, an appeal or a promise lets the AI volunteer one more fact if it fits.
25. **Each question once a day** per NPC; a promise to reassure works once per NPC ever; the AI may nudge trust by 1 at most once per NPC per day. Threats raise fear and lower trust, and frightened NPCs talk.
26. **The leak filter is a second line of defense.** It always catches the Truth and the twist when repeated, and most clues, but only about half of NPC secrets, because many are short phrases ("they are not who they say they are") with no rare words. The first line is that the prompt never contains facts the NPC may not say. If you write new secrets, give them a distinctive noun.

## M7

27. **Provider details are unverified.** The DeepSeek and GLM base URLs and model names in `ai-settings.example.json` are from memory, and MiMo is a placeholder. Check them before the first real run.
28. **Token budget.** On the fake model a Run costs about 9,000 tokens (1 flavor call, about 15 Director calls, 6 NPC lines). Real play will have more NPC lines; expect roughly 15,000 to 25,000 tokens a Run. The harness measures the real number per model.
29. **One retry, then fall back.** A bad reply is sent back once with the reason; a second failure uses the rules or a pre-written line. Transport failures (timeouts, 5xx) get the same single retry. Timeout is 20 seconds per call; the slow fake profile shows a p95 near 7 seconds, which would feel slow on a phone for NPC lines. Consider a cheaper, faster model for dialogue.
30. **JSON mode** (`response_format: json_object`) is on by default; turn it off per model with `"jsonMode": false` if a provider rejects it. Replies wrapped in prose or code fences are still accepted.
31. **Seed flavor is checked for leaks too**, against every hidden fact, and the twist about a drowned rival was reworded ("came back with salt-white eyes") so the leak filter can recognize it.

## M8

32. **The key lives in the browser.** It is stored in localStorage on that device and sent only to the provider's base URL. Anyone with the phone can read it; use a key with a low spending limit.
33. **CORS.** Some providers refuse calls from a web page (no CORS headers). "Test connection" says so when that happens. If the chosen provider blocks it, the next step is a tiny proxy (for example a Cloudflare Worker) holding the key.
34. **Timing difficulty.** The tap window is the Attack pattern's `windowMs` (x1.6 with Assist in Settings). Parry is the middle third. Touch latency on Android varies; tell me if it feels unfair and I'll add a calibration step.
35. **One save slot.** Starting a new Run replaces the saved one. Multiple slots can come later.

## M9

36. **How much harder it gets.** Difficulty runs 0 to 0.8: +0.07 per completed Beat, +0.05 per Region depth, +0.15 for a boss, up to +0.06 for quick enemies. At the last boss the tap window is about 65% of the first fights' and the perfect zone about 60% of that. Tell me if the end feels too tight or still too easy; the numbers are in one place (`timingFor`).
37. **Misses are total.** A missed strike does no damage and its stun or weaken does not land either. Heals, guards and other non-damaging skills are never timed. You also time your companions' strikes, since you pick their skills.
38. **Chases replace dice.** Sneaking past enemies used to be one roll; now a failed roll gives you a chase to escape. That makes sneaking a little stronger for a skilled player (simulated sneaky Runs avoid about 5.7 Fights instead of 3.9). Talking your way past still fails straight into a Fight.
39. **Not yet a chase:** pursuing an NPC who betrays you, or a timed escape from the finale. Easy to add as more chase origins if you want them.

## M10

40. **Night is only a look.** The engine has no time of day; the client calls the last third of each in-game day (minutes 4 to 6 of 6) night and darkens the village. Nothing plays differently at night yet. If you want night to matter (more sneaking, different events), that is an engine change.
41. **One village shape for every Region.** All Regions share the same walkways and houses; what changes is where things stand (from the Region id) and what is there. Distinct shapes per Region kind (harbor, chapel, marsh) are the next step for the 3D side.
42. **Greybox art.** Shapes only: no models, textures or animation yet. The hero, people and enemies are simple glass figures.
43. **Bundle size.** three.js makes the page about 0.8 MB of script (about 200 KB gzipped). It loads once and is cached; if first load on mobile data feels slow I'll load the 3D part only when the world opens.
