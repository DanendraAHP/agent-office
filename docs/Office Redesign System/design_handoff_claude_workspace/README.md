# Handoff: Claude Workspace redesign (formerly "Claude Office")

## Overview
This is a redesign of the office web app in this repo (`packages/web`). The app shows Claude Code sessions as **floors**, the sub-agents working on them as **characters** at desks in a 3D isometric office, and the user as the **Engineering Manager (EM)**, who answers permission requests and questions in an **inbox**.

The redesign covers the brief in `docs/design-handover.md`:
- fixes the empty-state card that covered the office, the label clutter, the panels that covered the canvas, and the inbox that took 370 px even when empty
- adds **model per agent**, a **Directory** (Roster, Skills, Tools, MCP servers), **AI builder helpers** for agents and skills, and **5 themes** (Modern, Vikings, Fantasy medieval, Renaissance, Futuristic)
- the product name is now **"Claude Workspace"** (top-bar wordmark)

## About the design files
The files in `designs/` are **design references built in HTML**. They show the intended look and behaviour; they are not production code to copy in. Rebuild them inside the existing app (React + react-three-fiber + Zustand store, see `packages/web/src`), using its patterns: `styles.css` variables, `scene/parts.tsx` cached blocks, drei `<Html>` overlays.

Open any `designs/*.dc.html` in a browser (keep `support.js`, `office-scene.js` and `theme-tokens.json` next to them). Each file is a pan/zoom canvas of artboards labelled with ids like `1a` or `2b`; this README refers to them by those ids.

`designs/office-scene.js` is a **vanilla three.js port of your own scene code**. It contains `createDefaultLayout()` from `shared/src/layout.ts`, the furniture from `Furniture.tsx`, the character from `Character.tsx` and the link arcs from `Links.tsx`, plus all the new theme furniture and outfits. Use it as the spec for geometry, sizes and colours; the numbers are the ones to port into the r3f components.

## Fidelity
**High fidelity.** Colours, type, spacing, copy and states are final, except the items in "Open items" below. Artboards are 1440×900 and must also work at 1280×800: the nav tabs clip inside `nav { flex:1; min-width:0; overflow:hidden }`, and the header uses `grid-template-columns: minmax(0,1fr)` so it can shrink.

---

## App shell (all screens)
```
grid-template-rows: 56px 44px 1fr          (top bar, floor strip, stage)
stage: grid-template-columns: 1fr [360px inbox | 52px rail]
```
- **Top bar (56 px):** `Claude Workspace` wordmark (Geist 700 14px) · `+ New floor` tab (dashed border) · floor tabs · right-hand group: camera segmented control `⟲ ⟳ ⤢` (30×30 each, one bordered group) · `Directory` (replaces Roster) · `Edit office` · `Theme <name> ▾` quick switch · `Settings`. The Inbox button is gone; the rail replaces it.
- **Floor tab:** 2 lines, height 40, padding 0 10px, radius 8. Line 1 is a status glyph, the name (Geist Mono 600 13px) and a count pill (`--accent`, #111 text, 11px/16px bold). Line 2 is the sub-status (Geist Mono 11px, `--muted`; waiting uses `#fdba74`). Active tab: border `#60a5fa` plus `box-shadow 0 0 0 1px #60a5fa55`. Closed tab: transparent background.
- **Floor strip (44 px, `--panel`):** the editable floor name (Geist Mono 700 13px, dashed underline) · "task" label + task text (600) · folder (mono 12px, muted) · legend on the right with glyph + label + bold count. It **replaces** the old floor header, and its states are shown in `4b`.
- **Canvas:** full bleed, nothing laid over it except the small agent card (bottom-left, 300 px) and the floating editor tools.

### Status glyphs (use everywhere: tabs, legend, labels, cards)
| status | shape | modern colour |
|---|---|---|
| working | filled circle 8px | `#4ade80` |
| reviewing | diamond (7px square rotated 45°) | `#facc15` |
| waiting for you | triangle 10×9 (`clip-path: polygon(50% 0,100% 100%,0 100%)`) + "!" | `#fb923c` |
| idle | hollow circle, 2px border | `#9ca3af` |
| not on this task | dashed hollow circle, 1.5px | `#64748b` |
| floor closed | square, radius 1 | `#4b5563` |
| failed | ✕ | `#f87171` |
| permission levels | ● allowed · ○ asks you · ⬣ octagon blocked | green / orange / red |
| MCP status | ● connected · ○ needs sign-in · ◆ error | |

---

## Screens

### Office Redesign.dc.html
- **1a · Busy floor, 2 inbox items, agent selected.** Inbox panel is 360 px (`--panel`, 12px padding, 10px gap). Header: "Inbox" + count + "this floor only" toggle + collapse button ⇥. Cards are described under Inbox below. The **Agent card** (bottom-left, 300 px, `#161b22f2`) shows name, status line, a **model chip** (`Sonnet` with a 6px dot) + `effort high` + "inherited from Engineer", the "Now" line, a meta line, and the buttons `Open in Roster` and `Show request`.
- **1b · No floors.** The floor strip reads: "**No floors yet.** [+ New floor] opens Claude Code in a terminal for one of your projects. … Sessions you start yourself show up too: `claude --agent claude-office:tech-lead`". The `+ New floor` tab is highlighted (border `--accent`, bg `#2a1708`). The roster stands dimmed at their desks. The inbox is a rail. **Nothing overlays the canvas.**
- **1c · All quiet.** The strip shows "All quiet · last activity 12 min ago" and the legend. The inbox is a rail showing 0.
- **1d · Offline.** The strip becomes the banner: bg `#2a1708`, border `#9a3412`, text `#fed7aa`, a spinner, "Office server is offline. Reconnecting… attempt 3", "Showing the last known state from 14:52…" and a `Retry now` button. The canvas gets `filter: saturate(.35) brightness(.78)` and the animation pauses. Inbox cards are disabled (opacity .55) with the explanation "You can't answer until the office reconnects…". Tabs dim to .6 and their sub-line reads "as of 14:52". The first connection uses the same strip with "Connecting to the office…" and no grey-out.
- **1e · Vikings** main screen (themed chrome, see Themes).
- **0 · Current build** recreation, for comparison only.

### Labels in the 3D scene (fixes the clutter)
- **Room names are floor decals**, not HTML. Each is a CanvasTexture plane lying flat (`rotation.x = -π/2`, y 0.095), 0.72 units high, width ≤ room.w − 0.8, placed at `x = room.x + 0.4`, `z = room.z + room.d − 1.15`. Font comes from `--font-decal` (see the design values). Drop " · Worktrees" and " · You". See `decal()` in office-scene.js.
- **One label per character**, anchored at the head (y + 1.9): status glyph · name · activity (mono 11px, max 190 px, ellipsis). Waiting agents get an orange border and orange activity text. The EM label is an orange pill "You" with the count.
- **Placement in priority order**, re-run every frame: hovered/selected → You → waiting → reviewing → working → idle. If a label's rect collides with one already placed (4px x and 2px y margins), it drops to **name only**, then **glyph only**. Waiting, selected and You never drop below name. Measure widths once per content change. See `overlays()` in office-scene.js.
- **Roles not on this task** have no label until hovered (raycast against an invisible 0.8×1.9×0.8 hit box).
- **Links** keep the current arcs (y 1.45, lift `min(4, dist·0.25)`), now rendered as an SVG overlay so each theme can style them. Dashes animate along the direction of the link, one cycle every 2.4 s.

### Inbox (Agents.dc.html · 2a)
- **Card:** bg `--panel-2`, 1px `--line`, radius 9, padding 10, gap 8. The left accent border is removed; the status glyph carries the meaning instead. Meta row: floor chip (mono 11/18), glyph, agent name, `QUESTION` tag for questions, seconds left. A 2px timer bar (orange for permissions, blue for questions). Title: 600 14px. Preview `pre`: bg `#0b0f14`, mono 12/1.5.
- **Buttons:** Approve (primary `#2563eb`, with `A` kbd) · Always allow · Deny… (border `#7f1d1d`, text `#fca5a5`, with `D` kbd) · To terminal (ghost). The kbd hints show **only on the oldest card**. Focus ring: `0 0 0 2px bg, 0 0 0 4px #93c5fd`.
- **Diff preview:** hunk header muted, `−` lines `#fca5a5`, `+` lines `#86efac`. Footer shows `+2 −1 · 1 file · Expand`.
- **Deny with note:** the input gets focus (border `#60a5fa`). `Deny` and `Back` buttons; "Enter sends".
- **About to time out (< 15 s):** card bg `#2a1708`, border `#c2410c`, seconds in `#fdba74` bold, a 3px red bar, and the text "Goes back to the terminal in 8 s".
- **Handed back:** the card collapses to a dashed one-line receipt with an "Undo 4s" link and fades out after 5 s.
- **Rail (52 px):** ⇤ button (32×32) · the word "Inbox" set vertically · count badge (empty: outlined grey; items: `--accent`).
- **Card arrives:** the rail pulses (border `--accent`, ring `0 0 0 3px #fb923c33`). The panel auto-opens with a 240 ms slide unless the user is typing in the Directory; in that case a peek card appears to the left of the rail. The panel auto-collapses 3 s after it becomes empty, unless the user pinned it open.

### Agent editor (Agents.dc.html · 2b), split view
Columns: `148px Directory rail | 252px roster tree | 1fr editor | 360px live office | 52px inbox rail`.
- **Directory rail:** DIRECTORY label (mono 11, letter-spacing 1.5), then Roster 12 · Skills 9 · Tools 31 · MCP servers 4 (an error diamond appears when a server is failing). At the bottom: Sync to Claude Code · Export plugin · "⇤ Back to office (Esc)".
- **Tree:** search + `New agent`. Each row shows a swatch, the name, badges (base / built-in / customized / `! extends missing`) and a **model tag**: an own value is coloured (opus `#c4b5fd`, sonnet `#93c5fd`, haiku `#86efac`); an inherited value is muted with ↑ ("↑ sonnet").
- **Editor header:** name 18/600 and inheritance chain (mono 12). Tabs: Settings | Compiled .md.
- **Identity:** Display name, Extends (select), Description (with the hint "Claude reads this to decide when to delegate.").
- **Model:** 5 cards in a grid, each a name + one-line hint:
  - Inherit: "Sonnet from Engineer" (the resolved value)
  - Sonnet: "Balanced default for everyday coding."
  - Opus: "Deepest reasoning, slower and pricier."
  - Haiku: "Fast and light for routine work."
  - Fable: "Creative, expressive writing and ideas."

  Selected card: border `#a78bfa`, bg `#221c35`, ✓. Below the cards, an **Effort** segmented control: inherit / low / medium / high / xhigh / max.
- **Capabilities:** rows for Skills, Tools and MCP, each a list of chips.
  - Inherited chip: bg `#132033`, border `#1d4ed8`, text `#bfdbfe`, plus "from Engineer" on the first chip of a group.
  - Removed inherited chip: dashed border, line-through, "removed ↺" (click to restore).
  - Own chip: bg `#1c222b`, border `#3a4350`, with ×.
  - `+ Add …` opens a **picker popover** (320 px): search, items grouped by source (MCP · server / Scripts / Built-in), a checkbox, and each item's permission level. Footer: "+ Add new tool in Directory…", which opens the add flow and returns to the agent with the new item attached.
- **Look and seat / Behaviour:** collapsed summary rows that expand in place. They hold the existing fields: color swatches, shirt, accessory, room, kind, permission mode, max turns, worktree, background, memory, base-template toggle, id.
- **Instructions:** "▸ Inherited from engineer (14 lines)" (collapsible) and the own-instructions textarea.
- **Footer:** Save · Create child · Reset to built-in / Delete · status text ("Unsaved · not synced yet").
- **Live office:** an office-scene focused on the agent's room (`focus` = room centre, zoom ×3.2). It reflects edits on save and stays clickable, and A/D still work.

### Agent builder helper (2c)
Entry: Roster → New agent → segmented **Describe it / From template / Blank**. Layout: `420px chat | 1fr draft | 52px rail`.
- **Chat:** user bubbles (bg `#1e2a3a`, border `#29466e`, radius 10 10 2 10). Assistant entries are labelled "DRAFT n · k CHANGES" and explain their choices. Suggestion chips. Composer with Send (Ctrl↵).
- **Draft:** every field carries a reason ("Why: …").
  - A field the AI changed: bg `#2a2410`, border `#a16207`, a `CHANGED` tag (bg `#facc15`), and per-field Accept (green outline) / Reject buttons.
  - Header: "3 changes to review" + `Accept all`.
  - Save and "Save and try it on a new floor" stay disabled until every change is resolved. Editing a field by hand counts as accepting it.
- **States:** empty (prompt + examples) · drafting (checklist + shimmer + Stop) · error ("Couldn't reach the model… Your description is kept." Try again / Fill it in myself) · saved (Try it on a floor / Sync).

### Directory (Directory.dc.html)
- **3a Skills:** filters All / Mine / This project / Plugins. Row: mono name, source badge, description, usage count. Detail: When to use · Instructions (markdown) · Files and scripts (+ Attach) · Allowed tools while loaded · Source (Mine / This project) · Used by (agent chips + "Attach to agent") · Edit | Preview SKILL.md tabs · Save / Refine with AI / Delete. The live office zooms to the Library.
- **3b Tools:** grouped list: BUILT-IN · READ ONLY, then SCRIPTS · YOURS, then MCP · BY SERVER (collapsible). Each row shows its permission level and agent count. **Add script tool** has these fields:
  - Name, Working folder, Command (`{files}` placeholder highlighted), Description, Arguments hint
  - Risk: 3 cards (Allowed / Ask me / Never)
  - **Test run:** an argument field, ▶ Run, and an output `pre` with the exit code and duration

  Footer: Add tool · "Add and attach to Data Engineer" (when opened from an agent picker) · Cancel.
- **3c MCP servers:** the list shows status shapes. The detail view shows the error message inline. **Add server** is a sheet from the right with steps 1 Pick → 2 Connect → 3 Choose tools:
  - catalogue grid + "Enter by hand"
  - transport (Local command / Remote URL) and the command or URL
  - env and secrets as a key/value grid; secrets are masked to the last 4 characters, and `show` reveals one for 10 s
  - scope (Mine / This project)
  - the test result ("Connected in 0.6 s · 9 tools found")
  - one row per discovered tool, each with a toggle, description and permission dropdown, plus an "All read-only on" shortcut
  - optional "Attach to agents now" chips

  The tool step unlocks only after a successful test. Footer: "Saved to .mcp.json in <project>".
- **3d Skill builder:** `400 chat | draft | SKILL.md preview` (read-only, syntax-coloured). The draft shows When to use, Steps, "Should trigger on" (✓ examples and one ✕ counter-example) and Suggested tools. The in-progress state shimmers the step being rewritten in both columns and keeps Save locked.

### Floors and Settings.dc.html
- **4a New floor:** a **popover anchored to the + New floor tab** (580 px, arrow), over a 40% dim, with the office still visible. Fields as today:
  - folder + Browse… + recent chips (selected chip uses `--accent`)
  - floor name
  - lead agent, with the model tag; unsynced custom agents show "(sync first)"
  - first task
  - **More options:** model segmented control ("agent's (opus)" / sonnet / opus / haiku / fable), permissions select, worktree toggle with the branch name preview

  Buttons: Open floor / Cancel, with the hint "Ctrl+Enter · Esc". If no terminal program is found, an error line appears and Open floor is disabled.
- **4b Floor tab and strip states:**
  - starting: spinner glyph, "starting in Windows Terminal…"
  - terminal hint: orange strip with a left border, "Type your first task there…", Hide
  - closed: square glyph; `Reopen in terminal` + Remove floor
  - failed: ✕, red tab and strip, "Couldn't start: …", Edit and retry / Remove floor
  - renaming: inline input, "Enter saves · Esc cancels"
  - editing the office: orange strip, "Exit editor"
- **4c Office editor:** top view with a grid, and the selected room outlined in `--accent` with corner blocks (as in Room.tsx). Floating toolbar (top-left): Select / move · Draw room · 3D view · Undo · Redo. Floating furniture palette (bottom-left, 4 columns). The right panel (320 px, left border `--accent`) holds:
  - the layout select ("in use" tag) + ⋯ menu (Export, Import, Use this layout, Factory reset, Delete) and Save * / Save as new / Discard
  - **room properties**: name, subtitle, kind, floor/wall swatches, x/z/width/depth, "Who sits here" as role chips + "Add role", a seat-count hint, Delete room / Delete with furniture
  - furniture properties: Rotate ⟲/⟳, Delete, and Colour for sofas and rugs

  The inbox is hidden while editing, and the tabs dim to .45.
- **4d Settings:** a 400 px sheet in the inbox's place (the inbox folds to the rail). Sections:
  - **THEME:** 5 live preview cards in 2 columns (selected: 2px `#60a5fa` ring), a "Use themed names" toggle, and an "Ambient effects" toggle (off by default, forced off under prefers-reduced-motion)
  - **APPROVALS:** EM away toggle; hand-back slider (10–290 s, step 10)
  - **START A FLOOR:** CLI snippet

  Clicking a theme card previews it on the canvas immediately (400 ms cross-fade).

### Themes.dc.html
For each of Fantasy (5a–c), Renaissance (5d–f) and Futuristic (5g–i): a busy main screen, a character and furniture close-up with the swap list, and a sheet of design values. Also the Vikings close-up (5j), the Vikings and Modern value sheets (5k, 5l), and **6a**: the component list, motion and interaction notes.

Themed copy (only when "Use themed names" is on):
| | Modern | Vikings | Fantasy | Renaissance | Futuristic |
|---|---|---|---|---|---|
| New floor | + New floor | + Raise a hall | + Raise a banner | + New commission | + LAUNCH DECK |
| Inbox title | Inbox | Petitions | Quest log | Correspondence | INCOMING |
| Approve | Approve | Grant | Seal it | Commission | AUTHORIZE |
| Always | Always allow | Always grant | Seal always | Always | ALWAYS |
| Deny | Deny… | Refuse… | Strike… | Decline… | REJECT… |
| Task label | task | saga | quest | commission | MISSION |
| Waiting tab | waiting for you | awaits the Jarl | awaits your seal | awaits the patron | awaiting command |
| Edit office | Edit office | Edit office | Edit keep | Edit palazzo | EDIT STATION |

Room names per theme: see `rooms` in `tokens/theme-tokens.json`, or `THEMES.<id>.rooms` in office-scene.js.

Chrome per theme:
- **Vikings:** carved-oak panels (`#1d1611` with a faint repeating-linear-gradient grain) and rivet dots. Inbox cards are **runestones**: `clip-path: polygon(14px 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%, 0 14px)`, bg `#2b2f33`, a rune line on top. Cinzel buttons.
- **Fantasy:** tabs are **heraldic banners** (`clip-path: polygon(0 0,100% 0,100% 100%,50% 82%,0 100%)`) in royal blue or crimson with gold borders. Parchment panels `#e9dcb8` with a double ink border. Approve is a red wax-seal button.
- **Renaissance:** a light theme. Cream paper `#f8f2e4`, Cormorant/EB Garamond, italic marginalia notes, a sepia dotted delegation stroke (`10 3 2 3`).
- **Futuristic:** frosted navy glass panels, thin cyan outlines, cut corner `calc(100% - 12px)`, Space Mono display, uppercase labels. Cards are headed "▲ TRANSMISSION · PERMISSION". The status ring becomes an additive-blended floor halo (CircleGeometry r 0.52, opacity .55).

3D swap lists (every piece is boxes, cylinders, cones, icosahedrons or tori, with flat colours and emissive glow; exact geometry is in `vikFurniture` / `fanFurniture` / `renFurniture` / `futFurniture` / `themedLook` in office-scene.js):
- **Vikings:**
  - desk → workbench + rune tablet
  - whiteboard → runestone
  - meeting table → feast table
  - sofa → fur bench
  - coffee → mead barrels
  - bookshelf → scroll rack
  - rug → bear pelt
  - lamp → brazier (point light, flicker)
  - server rack → forge + anvil
  - arcade → hnefatafl board
  - plant → pine
  - also: snow (700 points), carved posts, wall shields
  - outfits: braids, fur mantle, round shield in the role colour, plus accessory swaps (torc, helmet, fur hood, horn, circlet)
- **Fantasy:**
  - desk → oak table + crystal ball
  - meeting table → round table
  - whiteboard → tapestry
  - bookshelf → spellbooks (some glow)
  - lamp → candelabra
  - server rack → potion shelf
  - plant → banner
  - coffee → tavern bar
  - also: crenellated walls
  - outfits: tabards; reviewers in wizard hats; helm, hood and crown + cape swaps
- **Renaissance:**
  - desk → drafting table + easel
  - server rack → turning gear machine
  - whiteboard → large easel
  - water cooler → marble fountain
  - arcade → globe
  - plant → cypress in terracotta
  - also: marble columns at corners and doors, checkered marble floors in the Patron's Study and Accademia, terracotta grid floors
  - outfits: doublets; robes and academician caps for reviewers; beret, ruff and laurel swaps
- **Futuristic:**
  - desk → glass desk + hologram
  - meeting table → holo table (spinning icosahedron)
  - lamp → light pillar
  - server rack → server core
  - bookshelf → archive core
  - plant → hydroponic tube
  - water cooler → hovering drone
  - arcade → VR ring
  - also: glass walls with lit edges, grid floor
  - outfits: suit light stripe; visor, android head, antenna and command halo swaps

**Status colours keep their meaning in every theme;** only the shades shift (see the design values). The glyph shapes never change.

---

## Interactions and behaviour
- **Shortcuts:**
  - A / D approve or deny the oldest permission (unchanged)
  - Esc closes the top-most layer: picker, then sheet, then Directory, then agent card
  - Ctrl+Enter submits New floor and builder messages
  - in the editor: R, Delete, Ctrl+Z / Ctrl+Y
- **Focus:** 2px ring in `--accent-2` with a 2px offset in every theme.
- **Motion:**
  - walk 2.6 u/s, swing 11 rad/s
  - typing: forearms at −1.15 rad ± 0.12 at 17 Hz
  - waiting: ring 1 ± 0.12 at 5 rad/s; "!" bobs 0.05
  - card arrive: 240 ms ease-out, slide 16 px + fade; leave: 200 ms collapse
  - rail badge: 1 → 1.25 → 1 over 300 ms
  - approve feedback: a themed 120–180 ms flourish
  - theme switch: canvas cross-fade 400 ms, chrome variables tween 200 ms
  - prefers-reduced-motion: no ambient effects; walking becomes a 150 ms fade
- **In-world shortcuts:** Library opens Skills, the server rack opens MCP servers, the EM desk opens the inbox.
- **Performance** (applies to the r3f build too): shadow map rendered on demand (`autoUpdate=false`, refreshed on layout or seat change), pixel ratio ≤ 1.5, materials cached by colour and options.

## State to add (store.ts)
- `theme: 'modern'|'vikings'|'fantasy'|'renaissance'|'futuristic'`, `themedNames: boolean`, `ambient: boolean`. Persist them in settings.
- `inboxMode: 'auto'|'pinned'`, plus derived `inboxOpen`. Auto-collapse after empty for 3 s.
- `panel: 'none'|'directory'|'settings'`, `directorySection: 'roster'|'skills'|'tools'|'mcp'`, `directoryReturnTo?: {agentId, field}` (for "Add new…" round trips).
- Builder: `draft`, `changes: {field, from, to, reason, status: 'pending'|'accepted'|'rejected'}[]`, `phase: 'empty'|'drafting'|'review'|'error'|'saved'`.
- New server endpoints: skills CRUD; script tools CRUD plus a `test-run`; MCP servers CRUD plus `test` (returns tools) and per-tool expose/permission; a builder `draft` endpoint (agent or skill) that takes a description and history and returns a draft plus changes.
- Template fields: `model` already exists. Add `skills` / `mcpServers` / `tools` add+remove semantics to match the chips (inherited, removed, own).

## Design values
- `tokens/themes.css` holds CSS variables per `[data-theme]`: `--bg --panel --panel-2 --line --text --muted --accent --accent-2 --primary --danger --status-* --link-delegation --link-waiting --scene-bg --ground --wall --font-ui --font-display --font-mono --radius*`, per-room `--room-<id>-floor`, and the 3D palette `--3d-*`.
- `tokens/theme-tokens.json` holds the same data plus themed room names.
- Fonts (Google Fonts): Geist, Geist Mono · Cinzel, Alegreya Sans · IM Fell English SC, Crimson Pro · Cormorant Garamond, EB Garamond · Space Mono, Chakra Petch · JetBrains Mono.

## Screen → repo files
| Design | Replaces or extends |
|---|---|
| Top bar, tabs (1a–1e) | `ui/TopBar.tsx`, `styles.css .topbar/.floor-tab` |
| Floor strip, empty, offline (1b, 1d, 4b) | `ui/FloorHeader.tsx`; `App.tsx` `.empty-hint` and `.conn-banner` (remove both) |
| Labels and decals | `scene/Room.tsx` (`Html` label → decal), `scene/Character.tsx` (tag + bubble → single label with collision pass), `scene/Links.tsx` |
| Inbox (2a) | `ui/Inbox.tsx`, `.inbox/.card` |
| Agent card | `ui/AgentCard.tsx` (add the model chip) |
| Directory, editor, builder (2b, 2c, 3a–3d) | `ui/Roster.tsx` (split into Directory + sections), new Skills/Tools/MCP views, `shared/src/roster.ts` |
| New floor (4a) | `ui/NewFloorDialog.tsx` (modal → popover) |
| Office editor (4c) | `ui/EditPanel.tsx`, `scene/Editor.tsx` |
| Settings, themes (4d, 5*) | `ui/Settings.tsx`, `scene/Furniture.tsx`, `scene/Character.tsx`, `scene/Office.tsx` (Lights, background) |

## Assets
There are no bitmap assets. Everything is drawn from primitives or text. Glyphs are the unicode characters already used in TopBar (⟲ ⟳ ⤢) plus CSS shapes. Runes in the Vikings cards are Elder Futhark unicode.

## Open items
- Model hints (Sonnet, Opus, Haiku, Fable) are designer copy; confirm or replace them.
- Themed wording is approved as is for now.
