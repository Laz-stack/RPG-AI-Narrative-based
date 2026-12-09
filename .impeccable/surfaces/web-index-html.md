---
version: 1
slug: "web-index-html"
primary_target: "web/index.html"
related_targets: []
---

# Surface: Hollowtide web client (web/index.html)

Scope: the whole playable game on a phone in portrait (tablet secondary). Mode: Experience; the work itself leads from the first viewport. Code-led build (no image generation available).
Job: play a full Run (30-45 min): explore Regions, take Routes, open chests, face Encounters, talk to NPCs, fight timed battles, choose an Ending, read the epilogue. Resume any time.
Constraints: engine in src/engine decides everything; the page only renders outcomes and offers legal actions. Thumbs only. Dim light. No invented art assets.

## Direction contract

THESIS: Hollowtide is a drowned chapel's window seen from inside at night: every screen is one leaded window whose panes are the game's working parts. It refuses the JRPG blue box menu and the parchment-and-gold fantasy panel.
OWN-WORLD: near-black lead ground (#0c0d10 family) with came lines 3px thick as every border; panes of deep saturated glass that glow only when active: sea-green Tide, cobalt for regions, ruby for danger and fights, amber lamp for the primary action, violet for NPCs and secrets. Glass has grain (SVG turbulence) and uneven light. Type: a narrow incised capitals face for names and titles, a sturdy humanist text face for prose.
STORY: the player reads where they are and what the Tide is doing, then taps one lit pane to act; outcomes land as new panes in the log; fights become a rose window; endings become the last window lit.
FIRST VIEWPORT: a tall lancet window filling the phone: arched top pane holds the Region name and pressure as a rising water line across the lower panes; middle panes are the narration; the bottom row of thick panes are the actions within thumb reach, the primary one lit amber.
FORM: Drowned Chapel Glass, my list position 1 (IMPECCABLE'S PICK, chosen over the rolled position 7); seed: seed:054c3ee24970cc02. Signature interaction: in battle, a rose window whose tracery spokes light in sequence toward the strike mark; tap as the light reaches it to dodge or parry. Motion: light fills a pane like dawn through glass; the Tide water line rises behind the leading.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## World screen: free roam (M10)

The world screen became a 3D stilt village (three.js) under a HUD of the same glass; the window of panes stays as the classic view in Settings and the WebGL fallback. Approved comp: layout A2 "Tide frame" from the free-roam canvas, with C2's night lantern and B2's choice stack; talking is comp D, a sheet over the live village.
FIRST VIEWPORT (roam): cobalt header pane (region, Day/Night, party health) with Log and Menu panes; the newest story line as a clear pane under it; the Tide gauge as ten leaded cells down the right edge while the scene's water rises with it; joystick bottom-left; the action stack for the thing you stand by bottom-right, its first act the one lit amber; the compass of nearest things along the foot.
In the scene, glass colour carries meaning exactly as in the panes: amber story doors, violet people, ruby enemies, sea chests, cobalt roads and locks.
