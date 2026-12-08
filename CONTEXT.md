# Seeded Narrative RPG

A personal single-player 3D turn-based RPG in which a seed code produces a complete, replayable story, and an AI director reshapes the road to its ending as the player acts.

## Language

### Runs and seeds

**Run**:
One complete play from a seed code to an Ending.
_Avoid_: Session, playthrough, game

**Seed code**:
The short shareable code that fully determines a Run's structure. The same Seed code always yields the same Run Seed.
_Avoid_: Seed (alone), world code

**Run Seed**:
The complete story backbone a Seed code expands into: Genre, Final Beat, Truth, Antagonist, Factions, Key NPCs, Beats, Twist, Regions and Locks.
_Avoid_: Scenario, campaign, save

**Flavor text**:
The wording an AI writes on top of a Run Seed (names, descriptions, introductions). It never changes structure and is stored per Seed code so it does not change on replay.
_Avoid_: Lore, content

**World state**:
Every current fact of a Run: where everyone is, who lives, what is unlocked, Pressure clock level. The only source of truth for the story.
_Avoid_: Game state, save data

**Run ledger**:
The record of how the player has played so far (Approaches used, deaths, Faction and NPC trust). Ending selection reads it.
_Avoid_: History, score

### Story structure

**Genre**:
The tonal family of a Run (dark fantasy, sci-fi, noir). It selects the Genre pack and changes names and flavor, not core gameplay.
_Avoid_: Setting, theme, scenario

**Genre pack**:
The authored content for one Genre: asset set, Classes, enemy types, event flavor, tone rules and display names.
_Avoid_: Skin, mod, theme pack

**Truth**:
The hidden fact about what the central threat really is. Revealed over the Run, never at the start.
_Avoid_: Secret, lore, mystery

**Antagonist**:
The character or faction who benefits from the Truth and works against the player.
_Avoid_: Villain, boss, enemy

**Faction**:
A group with its own want, fear and secret that pursues an agenda on the world clock.
_Avoid_: Guild, side, party

**Beat**:
A required story step stated as a goal, not a place. Each Beat has at least three Routes.
_Avoid_: Quest, mission, objective

**Final Beat**:
The last Beat of a Run. Its Objective and Finale type are fixed by the Run Seed and shown to the player at the start.
_Avoid_: Final boss, endgame

**Objective**:
What the Final Beat asks of the player (seal, destroy, bargain with, claim or escape the threat).
_Avoid_: Goal, win condition

**Finale type**:
How the Final Beat is played: a battle, a choice scene, or a battle followed by a choice. A battle finale can be turned into a choice scene by preparation.
_Avoid_: Boss type, ending type

**Twist**:
One hidden reversal late in the Run that changes what earlier events meant.
_Avoid_: Reveal, plot point

**Route**:
A concrete way to complete a Beat or open a Lock, built on one Approach.
_Avoid_: Path, solution, branch

**Approach**:
A kind of play the player uses (talk, sneak, steal, read, fight).
_Avoid_: Method, playstyle, tendency

**Ending**:
One of the roughly six outcomes a Run can reach, picked by code from the Run ledger and narrowed by the player's last-scene choice. A bad Ending is still an Ending.
_Avoid_: Game over, result

### The Director

**Story tick**:
A moment that wakes the Live Director: a Beat completes, a Key NPC dies or changes sides, a Region is entered, or in-game days pass.
_Avoid_: Turn, update, trigger

**Live Director**:
The AI role that, at each Story tick, picks Events from the Event library to keep the Run moving.
_Avoid_: Game master, AI DM, narrator

**Event**:
One authored, playable story occurrence in the Event library (a rumor, a letter, an ambush, a faction shift, an ally arriving). The Director chooses Events and never invents them.
_Avoid_: Trigger, scene, script

**Pressure clock**:
The Run-wide measure of rising danger. It advances when the player stalls and eases when the player struggles. Each Genre gives it its own name.
_Avoid_: Tide, doom clock, timer, tension

### World

**Region**:
A major area of the map built from the modular kit. A Run has three or four.
_Avoid_: Level, zone, map

**Lock**:
A gate on part of a Region. Each Lock has at least two Routes to open it.
_Avoid_: Door, barrier, gate

**Encounter**:
A visible group of enemies placed on the map that can be fought, avoided or talked past.
_Avoid_: Spawn, mob, random battle

### People

**NPC record**:
The data that defines one character: want, fear, secret, trust and fear toward the player, known facts, memory and agenda. An NPC can never reveal a fact outside its known facts.
_Avoid_: NPC profile, persona

**Key NPC**:
A character with a full NPC record and live AI dialogue. A Run has six to eight.
_Avoid_: Main character, major NPC

**Minor NPC**:
A character with templated lines only.
_Avoid_: Extra, townsperson

**Archetype slot**:
A story role a Key NPC fills (mentor, traitor, rival, witness). The same slot is filled by a different person with a different secret on each Seed code.
_Avoid_: Role, character type

**Companion**:
A Key NPC who joins the player's party and fights alongside them.
_Avoid_: Ally, follower, sidekick

### Combat

**Class**:
A character's combat role from the Genre pack (for example knight or mage). Independent of Archetype slot. No two party members share a Class, and a Key NPC with a True form shows a different Class once revealed.
_Avoid_: Job, role, build

**Fight**:
One turn-based battle started by an Encounter or an Event.
_Avoid_: Battle, combat, match

**Attack pattern**:
A reusable timing shape for an enemy attack (single strike, double strike, delayed strike, sweep, projectile) that the player can answer with a Defense result.
_Avoid_: Move set, animation

**Defense result**:
How an enemy attack resolved against the player: hit, dodged or parried.
_Avoid_: Block result, outcome

**Betrayal**:
A Key NPC or Companion acting against the player, either in a Fight or by aiding the Antagonist unseen.
_Avoid_: Defection, backstab

**True form**:
The hidden identity and Class a Key NPC reveals at a Betrayal (for example a priest who is really a demon).
_Avoid_: Disguise, secret identity, transformation

**Setback**:
The cost of losing an ordinary Fight (a lost item or trust, and the Pressure clock advancing). The Run continues.
_Avoid_: Penalty, game over, death
