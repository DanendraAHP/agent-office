# Prompt for Claude Code

Paste everything below the line into Claude Code, run from the repo root, after unzipping the handoff to `docs/design_handoff_claude_workspace/`.

---

Implement the Claude Workspace redesign described in `docs/design_handoff_claude_workspace/README.md`.

Context:
- This repo is the office app for Claude Code (React + react-three-fiber web UI in `packages/web`, shared types, layout, seating and the roster compiler in `packages/shared`, server in `packages/server`).
- The handoff folder has:
  - `README.md`: the full spec, so read it all before you start
  - `tokens/themes.css` and `tokens/theme-tokens.json`: design values for 5 themes
  - `designs/*.dc.html`: HTML design references; open them in a browser and match them
  - `designs/office-scene.js`: a vanilla three.js port of our own scene code, with all theme furniture, outfits and the label placement logic; use it as the geometry and colour spec, not as code to ship
- The product name is now "Claude Workspace". Change the visible title and splash text. Keep the plugin id, CLI name and `claude-office:` agent prefix unchanged for now.

How to work:
1. Read the README and `designs/office-scene.js`, then read every file listed in the README's "Screen → repo files" table before you change anything.
2. Make a short plan and work in the phases below. After each phase, run `npm run typecheck` and `npm test`, fix anything you broke, and commit.
3. Use the existing patterns: the `styles.css` variables, the Zustand store in `store.ts`, the cached blocks in `scene/parts.tsx`, and drei `<Html>` for overlays. Replace the hard-coded colours in `styles.css` with the variables from `tokens/themes.css`, and apply the theme with `<html data-theme="…">`.
4. Don't remove any existing feature. If something in the README conflicts with how the code works, keep the behaviour, follow the design as closely as you can, and note it for me.
5. Ask me before adding new npm dependencies.

Phases:
1. **Shell:**
   - new top bar: wordmark, tabs with status glyphs, camera group, Directory, Edit office, Theme switch, Settings
   - 44 px floor strip with all its states, replacing FloorHeader
   - remove `.empty-hint` and `.conn-banner` from App.tsx and move their content into the strip
   - inbox panel and 52 px rail with auto-open and auto-collapse
2. **Scene labels:**
   - room names as floor decals (CanvasTexture), replacing the Room.tsx `Html` label
   - one label per character with the priority/collision pass, replacing the separate name tag and bubble
   - links styled per theme
   - status glyph component used everywhere
3. **Inbox cards:** every state in README section "Inbox". Keep the A/D/Esc shortcuts.
4. **Directory and agent editor:**
   - Roster becomes a split view: Directory rail, tree, editor, live office mini view
   - model cards + effort control, capability chips (inherited / removed / own) and pickers
   - Look/Behaviour rows that fold in place
   - model tag on tree rows and on the AgentCard
5. **Skills, Tools, MCP servers:** server endpoints + store + views, the script-tool test run and the 3-step MCP add flow.
6. **Builder helpers:** agent and skill drafting with per-field Accept/Reject. Put the model call behind one server endpoint, and tell me which API or approach you chose before building it.
7. **New floor popover, office editor panel tidy-up, Settings sheet with the theme picker.**
8. **Themes:**
   - port the furniture and outfit variants from `office-scene.js` into `scene/Furniture.tsx` and `scene/Character.tsx`, switched by `theme`
   - per-theme lights and background in `Office.tsx`
   - themed copy table, "Use themed names" and "Ambient effects" toggles, prefers-reduced-motion
9. **Polish:** test at 1440×900 and 1280×800, keyboard focus rings, WCAG AA contrast. Run `npm run build` so the committed plugin build stays current.

Start with phase 1. Tell me your plan for it before writing code.
