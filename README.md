# Agent Office

A 3D office for Claude Code. Every Claude Code session is a **floor** with its own Tech Lead, and every agent works at a desk. You are the **Engineering Manager**: tool calls that need permission, and questions from agents, land in one inbox, and you approve them with a click.

![The office with a busy floor and two items in the inbox](docs/screens/office.jpg)

- **Live office.** Agents walk to their room when they start, show what they are doing in their label, and head to the pantry when they finish. When labels crowd, the less urgent ones shrink to a name or a status shape; agents waiting for you always keep their name. Room names are painted on the floor, and roles that aren't on the task show their name when you hover their desk. Moving dashed lines show who delegated to whom, and who is waiting for you.
- **One approval inbox.** Approve, deny with a note, "always allow", or hand a request back to the terminal (you can undo that for 4 seconds). Edits show a diff with the lines added and removed. A card turns orange in its last 15 seconds; if you don't answer in time, the normal terminal prompt appears, so nothing gets stuck.
- **Agent builder with inheritance.** Make a `Programmer` base and a `Data Engineer` that extends it: tools, skills, MCP servers and instructions add up. The office compiles them into ordinary Claude Code agent files.
- **Room editor.** Draw rooms, place desks, plants, sofas and whiteboards, choose who sits where, and save and share layouts as JSON.
- **Starter team.** Tech Lead, Spec Writer, BE, FE, Data and QA Engineers, SRE, a senior code reviewer, a security reviewer and a tech writer.

It wraps the Claude Code you already use, through plugin hooks and a small MCP server. It does not replace the terminal or change how Claude Code signs in.

## Install

You need Claude Code and **Node.js 20 or newer** on your PATH.

```
/plugin marketplace add DanendraAHP/agent-office
/plugin install agent-office@agent-office
```

Then restart Claude Code.

## Use

1. **Open the office:** run `/agent-office:office` in Claude Code. It starts the local office server and opens it in your browser.
2. **Start a floor:** click **+ New floor**. In the panel that opens under it, pick a project folder (or click **Browse…**, or one of your recent folders) and the lead agent, and optionally give a first task. **Ctrl+Enter** opens the floor and **Esc** closes the panel. The office opens a terminal tab running Claude Code with the Tech Lead as the lead agent, and the floor appears right away. You type to the lead in that tab; everything it and its team do shows up in the office.
   - Windows uses Windows Terminal (all floors become tabs of one "agent-office" window), or a Command Prompt window if Windows Terminal isn't installed. macOS uses Terminal. Linux uses the first terminal it finds (gnome-terminal, konsole, kitty, xterm, …).
   - **More options** lets you choose the model (or keep the agent's own), the permission mode, and a **git worktree** so several floors can change the same repository without stepping on each other. It shows the branch name the worktree will get.
   - Custom agents marked "sync first" need **Sync to Claude Code** in the Directory before a terminal can start them.
   - The first time you open a folder, Claude Code asks in the terminal whether you trust it. Answer there.
   - Leave a floor with `/exit` (or Ctrl+C twice). **Reopen in terminal** on a closed floor resumes its conversation.

   You can also start sessions yourself; any Claude Code session shows up as a floor:

   ```
   claude --agent agent-office:tech-lead
   ```
3. **Name the floor:** set it in **+ New floor**, click the floor name in the strip under the tabs, or run `/agent-office:floor REV-123 date filter`.
4. **Approve:** permission requests appear in the inbox on the right. It opens by itself when a request arrives and folds into a thin rail once everything is answered (click the rail to keep it open). **A** approves and **D** denies the oldest request.

In the office itself, a bookshelf opens your Skills, the server rack opens MCP servers, and your own desk opens the inbox.

Everything works from the keyboard: every control shows a focus ring, **Esc** closes the top-most panel, and **Ctrl+Enter** sends forms and builder messages. Text meets WCAG AA contrast in every theme, and with "reduce motion" set in your system the office skips ambient effects and characters fade to their desks instead of walking.

No session at hand? `agent-office demo` fills the office with example floors and two inbox items you can answer. It doesn't use Claude or spend tokens.

### Roster (agent builder)

![The Directory: an agent with inherited tools, next to a live view of its room](docs/screens/directory.jpg)

Open it with **Directory** in the top bar: the roster tree sits next to the editor and a live view of the agent's room (Esc goes back to the office). Each agent picks a model (Sonnet, Opus, Haiku, Fable, or inherit) and an effort level; the tree shows each agent's model, with ↑ when it is inherited. Tools, skills and MCP servers are chips: blue ones are inherited (click to cross one out for this agent), and **+ Add** searches what your agents already use or takes a new name. Built-in agents are read-only. **Customize** one to override it, or use **Create child** to extend it. **Sync to Claude Code** writes your agents to `~/.claude/agents` (every project) or `<project>/.claude/agents` (to commit for your team). Files you wrote yourself are never overwritten. **Export plugin** creates a plugin and marketplace folder with your agents, ready to push to GitHub.

**New agent** opens the AI builder. Describe the agent in your own words, and Claude drafts it: which agent it extends, its model, tools, skills, MCP servers, room and instructions, with a reason for each choice. Keep chatting to refine it. Each field a new draft changes turns yellow and waits for **Accept** or **Reject**, and saving unlocks once you have decided on every change. **Refine with AI** in the editor does the same for an agent you already have. You can also start **From template** or **Blank**, as before.

The builder runs your own Claude Code headless (`claude -p` with Opus, no tools, hooks off, nothing saved to your session history), so it uses your Claude login and plan and needs no API key. A draft takes about 10 to 25 seconds, and **Stop** cancels it.

Templates live in `~/.agent-office/roster/*.yaml`, so you can also edit them by hand:

```yaml
id: data-engineer
displayName: Data Engineer
extends: engineer          # inherits engineer's tools and instructions
description: Owns schemas, migrations and queries.
room: data-room
color: purple
model: opus                # sonnet | opus | haiku | fable, or leave it out to inherit
effort: high
tools: { add: [mcp__postgres__query], remove: [Write] }
skills: [sql-style]
removeSkills: [tdd]        # drop a skill a parent added (also removeMcpServers)
prompt: |
  Every migration ships with a rollback.
```

### Skills, script tools and MCP servers

The Directory also lists your **Skills**: the ones in `~/.claude/skills` (Mine), in the current floor's project (`.claude/skills`, to commit for the team), and those of installed plugins (read-only). Edit a skill's "when to use", instructions and allowed tools, attach files to it, and attach it to agents. **New skill** and **Refine with AI** open the same AI builder as for agents: it drafts the SKILL.md with example requests that should (and shouldn't) trigger it, and shows the file as it will be written.

**Tools** shows each built-in tool with the permission level your Claude Code settings give it, and your **script tools**: commands such as `node scripts/lint-sql.js {files}` that agents may run. Each `{name}` becomes an argument the agent fills in. Pick a risk level: **Allowed** runs without asking, **Ask me** lands in the inbox with the exact command, and **Never** is refused. **Run** tries the command in the floor's project first.

Script tools are tools of the office MCP server, so every session with the plugin sees them. They run without a shell, and an argument containing a shell character (`&`, `|`, `<`, `>`, `^`, `"`, a backtick, `;`, `$` or `%`) is refused. In an agent's Tools picker, **+ Add new tool in Directory…** creates a tool and attaches it in one go.

**MCP servers** lists the servers Claude Code loads for the current floor's project: yours, the project's `.mcp.json`, local ones and plugins'. Each one shows its status (connected, needs sign-in, or error) and its tools, and you can allow or hide each tool. **Add server** works in three steps:
1. Pick one from the catalogue, or enter it by hand.
2. Connect: the office starts the server (or calls its URL) and lists its tools.
3. Choose which tools agents get, and attach the server to agents.

Saving goes through `claude mcp add-json`, so Claude Code writes its own config. For "This project", secret values never land in `.mcp.json`: it holds `${NAME}` references, and you set those variables in your environment. Tool levels become allow and deny entries in Claude Code's settings. The office keeps a list of the entries it added, in `~/.agent-office/permissions.json`, and only ever changes those.

### Office editor

![The office editor in top view, a room selected](docs/screens/editor.jpg)

Click **Edit office**. The tools float over the office (top left): **Select / move**, **Draw room**, **3D view**, **Undo** and **Redo**. The furniture palette sits at the bottom left: pick a piece and click the floor to place it. **R** rotates, **Delete** removes, and **Ctrl+Z** / **Ctrl+Y** undo and redo. Clicking something without moving it doesn't count as a change.

The panel on the right has two parts. The first is the layout: pick one, then **Save**, **Save as new** or **Discard**; **⋯** holds Rename, Export, Import, Use this layout, Factory reset and Delete. The second shows whatever you selected. A room has its name, kind, colours, position and **Who sits here**, the agents whose desks are in it, with a hint such as "2 desks = 2 seats. A third Data Engineer would stand." A piece of furniture can be rotated, deleted, or recoloured (sofas and rugs). Desks are seats: agents sit at the desks of the room their role is assigned to. Use **Export** and **Import** to share a layout.

### Settings

**Settings** opens a panel in the inbox's place (the inbox folds to its rail and keeps its count). Pick a theme from the five previews (the **Theme** menu in the top bar lists them too), and choose whether to use the theme's own names for rooms and buttons. You can also turn ambient effects on or off; they are always off when your system asks for reduced motion. Under Approvals you set **EM away** and how long a request waits before it goes back to the terminal. **Esc** closes the panel.

![The office in Vikings, Fantasy, Renaissance and Futuristic](docs/screens/themes.jpg)

Each theme restyles the whole office, not just its colours:
- **Vikings:** workbenches with rune tablets, a forge, feast tables and braziers, fur and shields on everyone, carved-oak panels and runestone cards.
- **Fantasy:** crystal-ball tables, potion shelves, battlements and banners, wizard hats for reviewers, banner-shaped floor tabs and a wax-seal Approve.
- **Renaissance:** drafting tables and easels, marble columns and checkered floors, doublets and berets, cream paper and Garamond.
- **Futuristic:** glass desks with holograms, server cores, glass walls with lit edges, visors and floor halos, frosted panels with cut corners.

Status colours keep their meaning in every theme, and the status shapes never change. The theme fonts ship with the plugin (SIL Open Font License), so nothing is loaded from the internet.

### Command line

The plugin puts `agent-office` on Claude Code's Bash PATH. Outside Claude Code, run `node <plugin folder>/dist/cli.mjs`.

```
agent-office start | stop | status | open | url
agent-office run-floor <session-id>     # used by the terminals the office opens
agent-office sync [--project DIR] [--all]
agent-office demo [--minutes N]
```

## How it works

```
claude (any session)  --plugin hooks (HTTP)-->  office server (127.0.0.1:47821)  --WebSocket-->  browser (three.js)
     ^                                            |  approval broker holds PermissionRequest
     '-------- allow / deny / no decision -------'  until you decide, or times out to the terminal prompt
```

- **Hooks** (`hooks/hooks.json`) post every tool call, subagent start and stop, prompt and session end to the office. Events from subagents carry `agent_id` and `agent_type`, so the office knows exactly who did what.
- **New floors** get their session id from the office (`claude --session-id …`), so the floor exists before Claude starts and every hook lands on it. The terminal runs a small launcher (`agent-office run-floor`) that starts `claude` with an argument list (no shell), reports back when it starts or exits, and leaves Ctrl+C to Claude. The launcher removes the parent session's `CLAUDECODE`/`CLAUDE_CODE_SESSION_*` variables, so a floor never mistakes itself for a nested session.
- **Approvals** use the `PermissionRequest` hook: the office keeps the HTTP request open until you decide (up to the timeout in Settings, at most 290 s).
- **The `office` MCP server** gives agents `status` (set the activity in their label) and `ask_em` (ask you a multiple-choice question in the inbox).
- **The AI builder** posts to `/api/builder/draft`, which runs `claude -p --model opus --tools "" --json-schema …` in `~/.agent-office/builder` and returns the structured draft. Hooks are off for that run, so drafting never shows up as a floor.
- **If the office is not running**, the hooks can't connect and Claude Code carries on as usual; you may see a short hook-error notice.
- **Security:** the server listens on 127.0.0.1 only and checks the Host header. The browser UI needs a private token, which `/agent-office:office` opens for you. Hook endpoints refuse requests from web pages.

Data lives in `~/.agent-office`: token, settings, roster, layouts, and the last office state.

## Develop

```
npm install
npm run build      # roster -> plugin agents, bundles server/cli/mcp, builds the web UI into plugins/agent-office/dist
npm test           # unit + HTTP tests, including replays of real recorded hook payloads (fixtures/)
npm run typecheck
claude --plugin-dir ./plugins/agent-office --agent agent-office:tech-lead   # try it without installing
```

For UI work, run `npm run dev:server` (rebuilds and restarts the server) and `npm run dev:web` (Vite on :5173, which proxies to the server). Then open `http://127.0.0.1:5173/?t=$(agent-office url | sed 's/.*t=//')`.

| Path | What it is |
|---|---|
| `packages/shared` | Types, hook normalizer, office reducer, roster compiler (inheritance), layouts and seating |
| `packages/server` | Office server, approval broker, storage, agent sync, CLI, demo |
| `packages/mcp` | The `office` MCP server (no dependencies) |
| `packages/web` | React + react-three-fiber UI |
| `roster/` | Starter agent templates, compiled into `plugins/agent-office/agents` |
| `plugins/agent-office` | The installable plugin; `dist/`, `agents/` and `roster/` are build output and are committed so the plugin installs without a build |

The committed build must stay current: run `npm run build` before you push. When you add `bin/agent-office` to git from Windows, mark it executable for macOS and Linux users: `git update-index --chmod=+x plugins/agent-office/bin/agent-office`.

## Privacy

Agent Office runs entirely on your computer. Its hooks and MCP server send events only to the office server on `127.0.0.1`, which stores its data in `~/.agent-office` (or an existing `~/.claude-office`). There is no telemetry and nothing is loaded from the internet, fonts included. Only two things you start yourself leave your machine: the AI builder runs your own Claude Code (`claude -p`), which talks to Anthropic like any Claude Code session, and **Test connection** on an MCP server contacts the server you configured.

## License

[MIT](LICENSE) © 2026 DanendraAHP. The bundled fonts (Geist and the theme fonts) are under the SIL Open Font License; their license texts are in `packages/web/public/fonts`.
