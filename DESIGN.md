---
name: Hollowtide
description: A drowned chapel's window seen from inside at night; every screen is one leaded window whose panes are the game's working parts.
colors:
  lead: "#050506"
  lead-hi: "#2a2c31"
  ground: "#0b0c0f"
  ink: "#f3ecde"
  ink-dim: "#c9bfac"
  ink-on-lit: "#1b1207"
  amber: "#6a3d0b"
  amber-lit: "#c58a1f"
  cobalt: "#182f66"
  cobalt-lit: "#2d52a6"
  ruby: "#5a1320"
  ruby-lit: "#9b2536"
  violet: "#36204f"
  violet-lit: "#5c3b8c"
  sea: "#0f403b"
  sea-lit: "#1d7366"
  clear: "#1b211f"
  clear-lit: "#2c3632"
  well: "#0c0f0e"
  tide-foam: "#7fd1bf"
  error-ink: "#ffb1a6"
typography:
  display:
    fontFamily: "Grenze, Alegreya Sans, serif"
    fontSize: "clamp(2.6rem, 13vw, 4rem)"
    fontWeight: 700
    lineHeight: 0.9
    letterSpacing: "0.06em"
  headline:
    fontFamily: "Grenze, Alegreya Sans, serif"
    fontSize: "clamp(1.7rem, 8vw, 2.3rem)"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
  title:
    fontFamily: "Grenze, Alegreya Sans, serif"
    fontSize: "1.7rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
  body:
    fontFamily: "Alegreya Sans, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "\"tnum\""
  action:
    fontFamily: "Alegreya Sans, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
    lineHeight: 1.2
  label:
    fontFamily: "Alegreya Sans, system-ui, sans-serif"
    fontSize: "0.9rem"
    fontWeight: 400
    lineHeight: 1.25
  group:
    fontFamily: "Grenze, Alegreya Sans, serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.1em"
  tag:
    fontFamily: "Alegreya Sans, system-ui, sans-serif"
    fontSize: "0.72rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
rounded:
  pane: "1px"
  tag: "4px"
  field: "6px"
  roundel: "50%"
spacing:
  came: "3px"
  pane-y: "11px"
  pane-x: "14px"
  group: "10px"
components:
  pane-action:
    backgroundColor: "{colors.cobalt}"
    textColor: "{colors.ink}"
    typography: "{typography.action}"
    rounded: "{rounded.pane}"
    padding: "8px 14px 8px 9px"
    height: "60px"
  pane-action-lit:
    backgroundColor: "{colors.amber-lit}"
    textColor: "{colors.ink-on-lit}"
    typography: "{typography.action}"
    rounded: "{rounded.pane}"
    padding: "8px 14px 8px 9px"
    height: "60px"
  pane-action-danger:
    backgroundColor: "{colors.ruby-lit}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pane}"
    padding: "8px 14px 8px 9px"
    height: "60px"
  pane-entry:
    backgroundColor: "{colors.clear}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pane}"
    padding: "11px 14px 12px"
  dock-button:
    backgroundColor: "{colors.clear}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pane}"
    padding: "6px 10px"
    height: "48px"
  input-field:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "8px 12px"
    height: "46px"
  tag:
    textColor: "{colors.ink}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "2px 6px"
  roundel:
    backgroundColor: "{colors.cobalt}"
    rounded: "{rounded.roundel}"
    size: "40px"
  tap-zone:
    backgroundColor: "{colors.amber-lit}"
    textColor: "{colors.ink-on-lit}"
    rounded: "{rounded.pane}"
    padding: "0 16px"
    height: "132px"
---

# Design System: Hollowtide

## Overview

**Creative North Star: "Drowned Chapel Glass"**

Every screen is one leaded window in a chapel the sea is taking back, seen from inside at night. The window is a single dark grid of lead; the panes set into it are the game's working parts: narration, party, choices, the dock. Glass rests dark and saturated, and lights up only where the player's attention is owed. The rejected references are the JRPG blue box menu and the parchment-and-gold fantasy panel.

Density is phone-first and tight. Panes butt against each other with nothing between them but a 3px came line, so a screen reads as one object rather than a stack of cards. Light is uneven inside each pane (a bright pool high left, a faint second pool low right, dark falloff toward the lead) and every pane carries a turbulence grain, so the glass never reads as flat fill.

Two pieces of the world carry the story. The Tide is a sea-green flood that rises over the whole window from below as pressure grows. In battle the window becomes a rose window whose petals light in sequence toward a strike mark.

**Key Characteristics:**
- One window per screen: the lead is the window background and panes are set into it 3px apart.
- Six glass colours, each with a resting and a lit value; lit means light is coming through.
- Narrow incised capitals for names and titles, a sturdy humanist sans for everything read.
- Hand-drawn SVG line icons at one stroke weight, set in round lead-ringed roundels.
- Motion is light: panes fill like dawn, the Tide rises behind the text.

## Colors

Near-black lead holding deep jewel glass; colour is assigned by meaning, and brightness is assigned by attention.

### Primary
- **Lamp Amber** (amber-lit): the one lit primary action on a screen (continue, the first story action, the timing tap zone, save, the active tab). Text on it switches to Soot Ink.
- **Banked Amber** (amber): resting amber glass, for physical attacks in battle, truths in the clue log, and companions in the party list.

### Secondary
- **Chapel Cobalt** (cobalt / cobalt-lit): regions, travel and ordinary routes; the resting colour of most action panes and secondary buttons.
- **Vigil Ruby** (ruby / ruby-lit): danger. Fights, enemy units, twists, the dead or betrayed, abandon-run, error toasts. Fight actions are shown lit ruby so a fight is never missed.

### Tertiary
- **Reliquary Violet** (violet / violet-lit): people and secrets. NPC speakers and their lines, favours, abilities that spend Mana, hints in the clue log.
- **Tide Sea-Green** (sea / sea-lit): the Tide and the sea. The busy banner, the flood layer, healthy HP fills, good-ending reveals. **Tide Foam** (tide-foam) is the bright edge: the Tide icon and the flood's crest.

### Neutral
- **Lead** (lead): every came line, every border, the window itself. Also petal outlines and roundel rings.
- **Lead Highlight** (lead-hi): the hairline around the outside of the window and the scrollbar thumb.
- **Night Ground** (ground): the page behind the window, with a faint blue-black glow from above.
- **Clear Glass** (clear / clear-lit): uncoloured panes. Narration, the dock, party cards, forms, the player's own lines; clear-lit marks the acting unit in battle.
- **Candle Ink** (ink): primary text on all resting glass.
- **Smoke Ink** (ink-dim): secondary lines, sublabels, HP numbers, group headings, the player's spoken lines.
- **Soot Ink** (ink-on-lit): text on lit amber glass only.
- **Font Well** (well): the inside of text inputs.
- **Coral Warning** (error-ink): form errors.

### Named Rules
**The One Lamp Rule.** Lit amber appears once per screen: the action the player most likely wants next. Everything else rests. Lit ruby for a fight is the only other lit action glass that sits beside it.

**The Meaning Before Brightness Rule.** Choose the glass colour from what the thing is (danger, person, place, sea), then decide whether it is lit from whether it needs the player now. Never pick a colour for variety.

**The Lead Is the Border Rule.** Borders, dividers, outlines and rings are always Lead (#050506). No grey hairlines, no coloured borders, no gaps showing the page.

**The Candle Not Lamp Rule.** In the 3D village, story doors and shards and the rest lamp burn candle-white (#f1e4c4), never amber; amber stays on the one lit act in the HUD.

## Typography

**Display Font:** Grenze 600/700 (with Alegreya Sans, serif)
**Body Font:** Alegreya Sans 400/500/700 and 400 italic (with system-ui, sans-serif)

**Character:** Grenze set in uppercase with open tracking reads as narrow capitals cut into stone; Alegreya Sans is warm, humanist and legible at phone size in dim light. Numbers are tabular everywhere.

### Hierarchy
- **Display** (700, clamp(2.6rem, 13vw, 4rem), 0.9): the Hollowtide wordmark in the title arch only.
- **Headline** (700, clamp(1.7rem, 8vw, 2.3rem), 1): the Region name in the arch; balanced wrapping.
- **Title** (700, 1.7rem, 1): speaker names in talk, screen titles (Log, Settings); 1.3rem for fieldset legends.
- **Group** (600, 1rem, 0.1em tracking, Smoke Ink): headings over groups of action panes ("The Story", "Here"), and the turn line in battle (600, 1.05rem).
- **Body** (400, 1.0625rem, 1.45): narration and dialogue panes. Arch lines and the player's own words are italic.
- **Action** (700, 1.0625rem, 1.2): action titles and skill names, with a 0.9rem Smoke Ink subline beneath.
- **Label** (400, 0.82 to 0.95rem): HP figures, sublabels, hints, dock labels; 0.86rem for the roam party row, Tide label and stack sublines.
- **Tag** (700, 0.72rem, 0.06em, uppercase): the Clue and Boss tags.

### Named Rules
**The Incised Capitals Rule.** Grenze is always uppercase with 0.06em tracking (0.1em for group headings) and only names things: the game, places, people, screens, form sections, battle verdicts (Parried, Dodged, Hit) and the tap zone. It never sets a sentence of prose.

**The Readable Glass Rule.** Anything the player reads for meaning is Alegreya Sans at 0.82rem or larger. Text over the arch or flood carries a soft dark text-shadow so it holds over bright glass.

## Layout

The window is a single-column CSS grid, full dynamic viewport height (100dvh), capped at 560px wide (620px with 20px side padding from 700px up) and centred on the ground. Its padding is 3px plus the safe-area insets, and every gap inside it is 3px: the gap is the lead showing through. Each screen is a fixed row template: an arch or header on top, a scrolling middle (narration or dialogue, bottom-anchored so the newest pane sits just above the actions), then the actions and a dock within thumb reach.

Rows of equal panes use `auto-fit` grids: party cards at 96px minimum, battle units at 140px, the three-column dock, two-column skills and tally. The actions list scrolls on its own and is capped at 46dvh (44dvh in talk) so narration always keeps room.

Pane padding sits around 11px by 14px for reading panes and 8px by 14px for actions; group headings take 10px above and 5px below. Touch targets are 44px minimum, 48px for the dock and flee, 60px for action panes and 132px for the battle tap zone.

## Elevation & Depth

Depth is light through glass, not objects floating over a page. Panes are flush with the lead; they look recessed because of an inner top highlight and an inner shadow at the edges, and luminous because of their gradient pools. The only cast shadow is the window's own, setting the whole window off the ground, and the busy banner's drop.

### Shadow Vocabulary
- **Glass bevel** (`box-shadow: inset 0 1px 0 rgb(255 255 255 / .07), inset 0 0 14px rgb(0 0 0 / .35)`): every pane.
- **Window set** (`box-shadow: 0 0 0 1px #2a2c31, 0 30px 60px -20px #000`): the window against the ground.
- **Banner drop** (`box-shadow: 0 10px 20px -10px #000`): the busy banner at the top of the screen.
- **Petal glow** (`filter: drop-shadow(0 0 4px rgb(255 200 110 / .55))`): lit rose petals.
- **Text lift** (`text-shadow: 0 2px 10px rgb(0 0 0 / .6)`): titles and status over the arch and flood.

### Named Rules
**The Light Not Lift Rule.** A pane gains emphasis by being lit (brighter glass, warmer roundel), never by rising off the window. No outer drop shadows on panes.

**The Tide Rule.** The Tide is one sea-green layer over the whole window, blended in screen mode, its height set to the Tide's share of the window and rising over 1.4s. It sits above the glass and under nothing interactive, and it never blocks taps.

## Shapes

Panes are rectangles with a 1px corner, as glass cut and set in lead. Curves are kept for things that are round in a real window: the lancet arch masking the top of the title and world screens, the circular rose window, and 40px roundels around icons. Fields take a slightly softer 6px corner and tags 4px. Nested panes (and the toast) get a 3px lead border so they sit in their own came. The arch carries a diamond quarry lattice and a 6px came along its curve. HP bars are 7px tall with a 2px lead border.

## Components

### Action Panes
Glass you press: the main control.
- **Shape:** full-width pane, 1px corner, 60px minimum height (52px for spoken replies, two-line clamp).
- **Resting:** coloured by meaning (cobalt, violet, ruby, sea, clear) with a roundel icon at left, bold title and a Smoke Ink subline.
- **Lit:** the same glass with light behind it (the lit value of its colour). Lit amber switches text to Soot Ink and fills the roundel with a warm radial.
- **Hover / Press:** hover brightens to 1.12; press nudges down 1px, scales to 0.985 and brightens to 1.18 over 180ms. Disabled glass desaturates to 0.35 and dims to 0.7.
- **Focus:** 2px Lamp Amber outline, 2px offset.

### Narration Panes
- **Style:** clear glass by default; sea for good news, ruby for harm, violet for people, amber for truths. A Clue tag sits inline at the start.
- **Fresh:** new panes fill like dawn: a warm light rises from the foot of the glass and fades over 1.8s while the glass settles from brightness 1.35.
- **Player lines:** italic, Smoke Ink, right-aligned with 22% left inset.

### Dock and Secondary Buttons
- **Dock:** three clear-glass panes (Log, People, Menu), 48px, icon plus label.
- **Small buttons:** 46px pane buttons for Begin, Test, Save, Part ways; cobalt for secondary, ruby for destructive, lit amber for the screen's commit.
- **Tabs:** a row of three 44px panes; the active one is lit amber and `aria-pressed`.

### Inputs / Fields
- **Style:** 46px, Font Well background, 2.5px lead border, 6px corner, 500 weight with 0.04em tracking; placeholder #8f887b.
- **Focus:** the global 2px Lamp Amber outline; caret and checkbox accent are Lamp Amber.
- **Error:** Coral Warning text below the field.

### Tags
- **Style:** inline uppercase label, 1.5px border in the current text colour, 4px corner, no fill. Used for Clue and Boss only.

### Party and Unit Cards
- **Style:** clear glass for allies, ruby for enemies, with name, a 7px lead-bordered bar and HP as `current/max` with the max dimmed. Bars fill sea-green when healthy and ruby when low or on enemies.
- **States:** the acting unit is lit; targetable units get a 2px inner amber ring that pulses; fallen units drop to 0.45 opacity and grey.

### The Arch
- The lancet-masked header pane: layered radial glass in cobalt, ruby, violet and a warm lamp pool, quarry lattice, grain, and the Region name, a one-line italic description and the Day and Tide status. On the title screen it stands tall (46dvh) with sea water rising inside it.

### The Rose Window (signature)
- Twelve petals around a dark eye inside a lead rim, at most 300px across. Resting petals are dark ruby radials; lit petals are amber radials with a warm glow, lighting up both sides toward a diamond strike mark at the top. A turbulence grain lies over it. The eye takes the verdict colour (lamp for parried, sea for dodged, ruby for hit), and the verdict word appears below it in Grenze at 1.5rem.
- **Tap zone:** a 132px lit amber pane under the rose, Grenze uppercase, the whole of it a target.

### Toast and Busy Banner
- **Toast:** a ruby pane with a 3px lead border, fixed above the bottom safe area.
- **Busy:** a sea-glass banner centred at the top with the waiting message; the app beneath stops taking input and its actions dim to 0.7.

### Free-roam HUD
The village is a full-screen 3D scene (#stage, ground #0f1b1e); the window's panes sit over it as a HUD, 560px max and centred. Only buttons, the joystick and windows take pointer events; every other touch reaches the scene.
- **Header:** a lead strip holding a lit cobalt title pane (Region in Grenze 1.55rem, Day or Night count, party row with 6px sea HP bars) and two 52px clear icon buttons. Text on the lit cobalt is Candle Ink, never Smoke Ink.
- **Story line:** the newest narration as a clear pane (violet for a fresh clue) with a 3px lead border, clamped to three lines, filling like dawn when new; tap opens the log.
- **Tide gauge:** ten leaded cells (22px by 300px) down the right edge, filling sea-green from the foot, with a lead-backed #9fe3d2 label.
- **Joystick:** a 128px leaded roundel of clear glass with a 3px lead cross and grain; its 54px knob is a sea-glass boss that brightens when held.
- **Action stack:** for the thing you stand by, its name as a lit pane in that thing's glass (Grenze 0.98rem uppercase), then the first act as the screen's one lit amber pane (58px), then the rest as 46px title-only panes in resting glass (amber falls back to clear).
- **Compass:** a lead strip at the foot with needles for the four nearest things, left to right by bearing, each in its thing's glass (story and rest clear, enemy ruby, person violet, lock and road cobalt, chest sea) with name and bearing word. One road is always kept. With nothing near: "Nothing else in sight" in Smoke Ink.
- **Talk sheet:** a conversation rises over the village as a sheet, transparent at the top and fading to lead between 26% and 60% of the height; the village stays live above it.
- **The world:** markers glow in brighter in-world glass (violet #7a5aa8, sea #2a9a88, clear #9fb3ad; the rest at their lit values). The water rises with the Tide. The last third of each day is night: fog from 8 to 34 units, hemisphere light 0.1, a lantern round the hero, and markers that wake within 9 units. Houses between the camera and the hero thin to 0.28 opacity. Reduced motion stops bobbing and camera easing.

## Do's and Don'ts

### Do:
- **Do** set every new surface as panes inside one window, 3px apart, with the lead as the only border colour (#050506).
- **Do** pick glass by meaning: ruby for danger, violet for people and secrets, cobalt for places and routes, sea for the Tide, amber for the lamp, clear for plain reading.
- **Do** light exactly one amber pane per screen for the likeliest next action, and use Soot Ink (#1b1207) on it.
- **Do** give every pane the uneven light (two radial pools over a darkening linear) and the grain overlay at 0.16 opacity.
- **Do** set names and titles in Grenze uppercase with 0.06em tracking, and everything read in Alegreya Sans.
- **Do** draw new icons as 24px SVG line drawings at 1.75 stroke with round caps and joins, set in a lead-ringed roundel.
- **Do** keep touch targets at 44px or more, and 60px for main actions.
- **Do** honour reduced motion: every animation and transition switches off.
- **Do** keep one lit amber in free roam: only the first act of the stack for the thing you stand by.

### Don't:
- **Don't** build blue box menus with white borders, or parchment and gold panels.
- **Don't** light more than one amber pane on a screen, or use lit glass as decoration.
- **Don't** put space between panes that shows the page; the gap is always lead.
- **Don't** lift panes with outer drop shadows or round their corners beyond 1px.
- **Don't** set prose, sentences or numbers in Grenze.
- **Don't** let the Tide flood layer catch taps or sit under the glass.
- **Don't** let HUD panes over the 3D scene catch touches unless they are controls.
- **Don't** light story markers in the world amber; they burn candle-white.
