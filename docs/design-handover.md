# Design brief: the office app for Claude Code agents

> Paste everything below this line into Claude Design. Attach these screenshots from `docs/`: `office.png` (a busy floor), `empty-state.png` (the empty-state problem), `roster.png` (agent editor), `editor.png` (office editor) and `new-floor.png` (New floor dialog).

---

I'm redesigning a working web app and want your design before I build it. Please read the whole brief first; the screenshots show the current build.

## 1. What the app is

A local web app that turns Claude Code (an AI coding agent that runs in the terminal) into a **3D isometric office you watch and manage**, a bit like a management game.

- **Floor** = one Claude Code session working on one task (for example "REV-1234 add date filter"). Floors appear as tabs. Each floor has a lead agent, usually the **Tech Lead**.
- **Agents** = AI workers shown as small low-poly characters at desks: Tech Lead, Spec Writer, BE Engineer, FE Engineer, Data Engineer, QA Engineer, SRE, Distinguished Engineer (code reviewer), Security Reviewer, Tech Writer. The lead delegates to specialists; several copies of one role can work at once ("BE Engineer 1", "BE Engineer 2").
- **You** = the Engineering Manager (EM). You sit in your own office in the scene. When an agent needs permission (run a command, edit a file) or asks a question, a card appears in your **Inbox**. You approve, deny with a note, or answer.
- The user is a developer. They keep the app open on a second screen all day, glance at it, and act on the inbox.

The product name is a **placeholder**. It currently says "Claude Office", but the name will change, so don't build branding around "Claude" and don't use Anthropic or Claude logos. Use a neutral wordmark slot.

## 2. What exists today (see screenshots)

- **Top bar:** title, then **+ New floor** and the floor tabs. Each tab shows a status dot, name, inbox count, and a status line: "working", "waiting for you", "quiet since 12 min ago", "closed today 15:27", "starting in Windows Terminal…" or "failed to start". On the right: rotate left and right, fit view, Roster, Edit office, Settings, Inbox.
- **Floor header:** "Floor REV-1234 · task: … · project folder". The name can be renamed inline. It shows the legend counts: Working, Reviewing, Waiting for you, Idle, Not on this task. Closed floors get "Reopen in terminal" and "remove floor".
- **3D office (the main canvas):**
  - an isometric orthographic camera that rotates in 90° steps, zooms and pans
  - rooms with low cut-away walls, floor colors and labels (EM Office, Tech Lead, Spec Desk, BE Room, FE Room, Data Room, Review Room, Security, QA Lab, Ops/SRE, Library, Hot Desks, Pantry)
  - furniture: desks with monitors (desks are seats), plants, sofas, meeting tables, whiteboards, coffee counter, bookshelves, rugs, lamps, server racks, water cooler, arcade cabinet
- **Characters:** a name tag above the head and a speech bubble below the feet, for example "editing budgets.ts", "peer-reviewing B2 · 2 findings" or "needs OK: Run the budget tests". There's a colored status ring at the feet and an animated "!" when the agent is waiting for you.
  - Roles not working on this floor stand dimmed at their desks ("not on this task").
  - Finished agents walk to the pantry and fade out.
  - Dashed animated arcs show who delegated to whom (blue) and who is waiting on the EM (orange, ending at the EM's desk).
- **Inbox (right column):** two card types.
  - *Permission:* floor chip, agent, seconds left, a countdown bar, a title ("Run: Run the budget tests"), a code preview (shell command or colored diff), and the buttons Approve, Always allow, Deny… (with a note) and To terminal.
  - *Question:* the question text, one button per option, and an optional note.
  - If nobody answers before the countdown ends, the request goes back to the terminal.
  - Shortcuts: A approves and D denies the oldest request.
- **Roster (agent builder, left drawer):**
  - an inheritance tree of agent templates (Engineer → BE/FE/Data/QA/SRE; Reviewer → Distinguished Eng./Security Reviewer; built-in vs custom vs customized badges)
  - the editor form: name, id, extends, base-template toggle, description, kind, room, model, color swatches, shirt color, accessory, tool checkboxes (inherited ones marked "from engineer", removing one crosses it out), skills, MCP servers, effort, permission mode, max turns, git worktree, background, memory, collapsible inherited instructions, own instructions
  - a "Compiled .md" tab
  - actions: Save, Create child, Delete or Reset, Sync to Claude Code, Export plugin
- **Office editor:**
  - top-down view with a grid and a right-hand panel
  - layout picker, Save, Save as new, Discard, Undo, Redo, Export, Import
  - tools: Select/move and Draw room, plus a furniture palette
  - room properties: name, subtitle, kind, floor and wall color, position and size, "who sits here" role checkboxes
- **New floor dialog:** project folder (text, Browse…, recent-folder chips), floor name, lead agent, first task, and "More options" (model, permission mode, own git worktree). It opens a real terminal tab running the agent.
- **Settings:** "EM away" (send approvals straight to the terminal), the hand-back timeout, how to start floors, and CLI commands.

## 3. Problems to fix

1. **The empty-state card covers the office** (`empty-state.png`). "No floors yet / + New floor" floats over the scene and hides it. Empty, loading and offline states must never block the office. Ideas: fold them into the floor-header strip, make them an in-world object (a reception desk or notice board you click), or show a small dismissible toast. The "No floor selected" header is also wasted space.
2. **Label clutter.** Room labels, name tags and speech bubbles overlap when agents sit close together (see "BE Engineer 1/2" in `office.png`). Propose a label strategy, for example:
   - name tags only for active agents, or on hover and when selected
   - bubbles truncated, with priority to waiting agents
   - room names as floor decals or wall signs rather than floating text
3. **Panels cover the office.** Roster and Settings slide over the canvas, and the roster form is a long, dense column. Prefer layouts that keep at least part of the office visible: a split view, a canvas that shrinks, or a full page for heavy editing with a clear way back.
4. **The inbox column takes 370 px even when empty.** It should collapse to a slim rail with a badge and open automatically when something arrives.

## 4. New features to design

### 4.1 Model per agent
- Each agent template picks a model: **Sonnet, Opus, Haiku, Fable**, or **Inherit** (from its parent template, or the session default).
- Show this prominently in the agent editor: a segmented control or cards with a one-line hint each (use placeholder copy; I'll supply the final wording). Show the inherited value when nothing is set ("Inherit: Sonnet from Engineer").
- Show the model on the roster list and in the agent card when you click a character.
- Keep the related "effort" control (low / medium / high / xhigh / max) next to it.

### 4.2 Directory: Skills, Tools, MCP servers (alongside Roster)
Right now only agents have a home. Add a **Directory** area with four sections (tabs or a left rail): **Roster (agents), Skills, Tools, MCP servers**. Each section has a searchable list, a detail view, an "Add" flow, and "Used by" (which agents use it). In-world tie-in is optional but welcome: clicking the Library could open Skills, the server rack could open MCP.

- **Skills:** reusable instruction packs an agent can load (in Claude Code a skill is a folder with a SKILL.md).
  - Fields: name, "when to use" description, instructions (markdown), attached files or scripts, allowed tools, source (mine / this project / from a plugin), used by agents.
- **Tools:** everything an agent can be allowed to use, in three kinds.
  - *Built-in* Claude Code tools: Read, Edit, Write, Bash, Grep, WebFetch… These are read-only entries with a description.
  - *Script tools:* a custom command or script the agent may run, for example `./scripts/check-migrations.sh`. Fields: name, command, description, arguments hint, working folder, and a risk level that decides allow / ask me / never.
  - *MCP tools:* listed under their server.

  Each tool shows its permission level (allowed, asks the EM, blocked) and the agents that use it. There's an "Add script tool" form with a "test run" area showing output.
- **MCP servers:** external integrations (databases, GitHub, Jira, browsers…).
  - Fields: name, transport (local command or remote URL), command or URL, environment variables and secrets (masked), scope (mine / this project), status (connected / needs sign-in / error, with the message), and the tools it discovered, each with a toggle. Also "used by agents".
  - Add flow: pick from a short catalogue or enter it by hand, test the connection, choose which tools to expose.

**Attaching to agents.** The agent editor gets three pickers: Skills, Tools, MCP. Each opens a searchable list from the Directory, and each attachment shows as a chip.
- Inherited chips show "from Engineer" and can't be removed directly; removing one crosses it out, as the current tool list does.
- An "Add new…" entry jumps to the Directory's add flow and returns to the agent afterwards.

### 4.3 Builder helpers (create by prompting)
- **Agent builder helper.** A "Describe the agent you need" box, for example: "a data engineer who writes Postgres migrations with rollbacks and never touches production".
  - The assistant drafts the template: name, which template it should extend and why, model, tools, skills and MCP with a reason for each, and instructions.
  - You refine by chatting ("make it read-only", "use Haiku") or by editing fields directly. Fields the AI changed are highlighted, and you accept or reject per field.
  - Finish with Save, plus an optional "Try it": open a floor with this agent.
  - Entry points: Roster → New agent → "Describe it" / "Start from a template" / "Blank".
- **Skill builder helper.** The same pattern for skills: describe it, get a drafted SKILL.md (description, step-by-step instructions, suggested allowed tools, example situations that should trigger it), refine, preview, save, and attach it to agents.
- Show the in-progress, ready-for-review, error and empty states.

## 5. Themes

Add a **theme picker** (in Settings, and as a quick switch in the top bar) with the current **Modern office** plus four new themes: **Vikings, Fantasy medieval, Renaissance, Futuristic**.

A theme changes the **look and the flavour text**, never the meaning:
- Same layout grid, rooms, roles and data.
- Status meaning stays fixed: working = green, reviewing = yellow, waiting for you = orange, idle = grey, not on this task = dimmed. Shades may shift per theme, but every status must also have its own shape or icon so it never depends on color alone.
- Make themed room names optional ("Use themed names" toggle).

For each theme, design:
- the main office screen (busy floor)
- a close-up of 2–3 characters and the furniture set
- an inbox card
- the floor tabs
- a token sheet (see section 7)

3D objects must be buildable from **simple low-poly blocks** (boxes, cylinders, a few cones and spheres, flat colors, optional emissive glow). Avoid detailed textures.

### Vikings: a Norse settlement on a fjord
- **Architecture:** timber longhouses with cut-away turf roofs, plank and flagstone floors, carved posts, shields on walls, snow outside the office edge.
- **Rooms:** EM Office → Jarl's High Seat; Tech Lead → Chieftain's Table; BE Room → The Forge; FE Room → Rune Carvers; Data Room → Mímir's Well; QA Lab → Proving Grounds; Review Room → The Thing (council ring); Security → Shield Wall; Ops/SRE → Longship Dock; Spec Desk → Saga Scribe; Library → Rune Stones; Hot Desks → Mercenary Camp; Pantry → Mead Hall.
- **Furniture:**

  | Office item | Viking version |
  |---|---|
  | desk | carved workbench with a glowing rune tablet |
  | meeting table | long feast table |
  | sofa | fur-covered bench |
  | whiteboard | standing runestone |
  | coffee counter | mead barrels |
  | bookshelf | saga scroll rack |
  | rug | bear pelt |
  | lamp | iron brazier |
  | server rack | anvil and forge |
  | arcade | hnefatafl board |
  | plant | young pine |
- **Characters:** braids, fur cloaks, iron helmets, round shields on the back. Accessory mapping: tie → torc, cap → helmet, beanie → fur hood, headset → horn, crown → jarl's circlet.
- **Palette:** fjord blue-black, weathered oak, iron grey, frost white, ember orange as the accent.
- **UI chrome:** dark carved-wood panels with iron rivets; inbox cards as small runestones; "Approve" reads "Grant", "Deny" reads "Refuse". Delegation lines are thrown ropes or rune trails. Optional falling snow and torch flicker.

### Fantasy medieval: a castle keep with a mages' guild
- **Rooms:** EM Office → Throne Room; Tech Lead → War Room; BE → Smithy; FE → Illuminators' Workshop; Data → Alchemist's Vault; QA → Testing Dungeon; Review → Council Chamber; Security → Watchtower; Ops/SRE → Gatehouse & Siege Engineers; Spec → Scriptorium; Library → Mage Tower Library; Hot Desks → Adventurers' Guild; Pantry → Tavern.
- **Characters:** knights, squires and robed wizards (reviewers as wizards with pointed hats); heraldic colors per role.
- **Furniture:** oak tables with crystal-ball monitors, banners, candelabras, bookshelves of spellbooks, round table, potion shelves, armour stands.
- **Palette:** castle stone grey, royal blue, crimson, gold leaf, candlelight amber; magic violet for delegation lines.
- **UI chrome:** parchment panels with ink borders. Inbox cards are decrees with a wax seal, and approving stamps the seal. Floor tabs are heraldic banners. The inbox can be called the "Quest log".

### Renaissance: a Florentine bottega and patron's palazzo
- **Rooms:** EM Office → Patron's Study; Tech Lead → Maestro's Studio; BE → Engineers' Workshop (gears and Leonardo-style machines); FE → Painters' Atelier; Data → Counting House (ledgers); QA → Hall of Experiments; Review → The Accademia; Security → Locksmiths' Guild; Ops/SRE → Waterworks; Spec → Codex Desk; Library → Biblioteca; Hot Desks → Apprentices' Bench; Pantry → Courtyard Loggia with fountain.
- **Characters:** doublets, smocks, berets (beanie → beret), scholars' caps; reviewers as robed academicians.
- **Furniture:** easels as monitors, drafting tables, globes, marble busts, arches and columns at room edges, terracotta pots.
- **Palette:** terracotta, ochre, sepia ink, marble white, verdigris green, gold.
- **UI chrome:** cream paper with codex-style marginalia, humanist serif headings. Delegation lines are sepia sketch strokes with small annotations, like a Leonardo notebook. Approval is "Commission" with a seal.

### Futuristic: an orbital station or neon HQ
- **Rooms:** EM Office → Command Bridge; Tech Lead → Ops Deck; BE → Core Systems Bay; FE → Holo Studio; Data → Quantum Data Vault; QA → Simulation Chamber; Review → Review Pod; Security → Defense Grid; Ops/SRE → Reactor & Docking Control; Spec → Mission Planning; Library → Archive Core; Hot Desks → Drone Bay; Pantry → Hydroponics Lounge.
- **Characters:** sleek suits or androids with visor accessories; the status ring becomes a glowing floor halo.
- **Furniture:** glass desks with holographic screens, light pillars, server cores, hydroponic planters.
- **Palette:** deep space navy, glass cyan, magenta and lime accents, emissive edges.
- **UI chrome:** frosted glass panels with thin neon outlines and a monospace display font. Delegation lines are light beams, and inbox cards are "incoming transmissions".

## 6. Constraints

- **Desktop first.** Design at 1440×900 and make sure it still works at 1280×800. The default is dark; themes may differ.
- **Tech stack:** React, a full-bleed three.js canvas, and HTML overlays positioned over 3D points for name tags, bubbles and room labels. Keep overlays light; dozens can be on screen.
- **The office stays the hero.** Act on the inbox without leaving it, and keep the current floor visible while editing agents whenever the screen allows.
- **Accessibility:** WCAG AA contrast for text, visible keyboard focus, shortcuts kept (A approve, D deny, Esc close, Ctrl+Enter submit), and never color alone.
- **Keep every current feature.** It can move, but it can't disappear.

## 7. What I need back

1. **Main office screen**, Modern theme, in four states: busy floor with 2 inbox items; empty (no floors, now non-blocking); all quiet; office offline (reconnecting).
2. Inbox: permission card (shell command, diff), question card, a card about to time out, collapsed rail with a badge.
3. Agent editor redesign: model selector, Skills/Tools/MCP pickers with inherited chips, and the agent builder helper flow (describe → draft → refine → review → save).
4. Directory: list and detail for Skills, Tools and MCP servers, the add flows (script tool with test run; MCP server with connection test and tool toggles), and the skill builder helper.
5. New floor dialog and the floor header states (starting, waiting in terminal, closed with Reopen, failed).
6. Office editor panel, tidied.
7. Theme picker, plus each of the four themes applied to the main screen with a character and furniture close-up.
8. **A token sheet per theme**, named so it maps to CSS variables. Examples: `--bg`, `--panel`, `--panel-2`, `--line`, `--text`, `--muted`, `--accent`, `--status-working`, `--status-reviewing`, `--status-waiting`, `--status-idle`, `--link-delegation`, `--link-waiting`, `--font-ui`, `--font-display`, `--font-mono`, `--radius`. Add per-room floor and wall colors and the 3D palette for characters and furniture.
9. A short component list with states, and notes on interactions and animation (character walk, typing, waiting pulse, card arrive/leave, theme switch).

Ask me if anything is unclear before you start the full set. A rough first pass of the main screen and one theme is a good first step.
