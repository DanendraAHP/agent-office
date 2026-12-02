// Opens a terminal running Claude Code for a floor, so you never have to start sessions by hand.
//
// The terminal runs `node <plugin>/dist/cli.mjs run-floor <sessionId>`; that small launcher reads the saved
// launch spec and starts `claude` with an argument array (no shell), so a first task with quotes or
// semicolons is passed through exactly. The session id is chosen up front (--session-id), which lets the
// office show the floor at once and route every hook from that session to it.
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { claudeDir, dataDir, pluginRoot } from "./paths.ts";
import { writeFileAtomic } from "./store.ts";

export const PERMISSION_MODES = ["default", "acceptEdits", "plan", "auto", "dontAsk"] as const;

export interface LaunchRequest {
  cwd: string;
  name?: string;
  /** Roster template id ("tech-lead"), a full agent name ("claude-office:tech-lead"), or null for plain Claude. */
  agent?: string | null;
  prompt?: string;
  model?: string;
  permissionMode?: string;
  /** Run the floor in its own git worktree: true for an automatic name, or a name. */
  worktree?: boolean | string;
}

export interface LaunchSpec {
  sessionId: string;
  cwd: string;
  title: string;
  args: string[];
  createdAt: number;
}

export interface TerminalInfo {
  id: "windows-terminal" | "cmd" | "terminal-app" | "linux" | "none";
  label: string;
  /** Linux: the terminal program that was found. */
  program?: string;
}

export interface TerminalCommand {
  command: string;
  args: string[];
  verbatim?: boolean;
}

const launchDir = () => path.join(dataDir, "launch");
export const specPath = (sessionId: string) => path.join(launchDir(), `${sessionId}.json`);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isSessionId = (s: string) => UUID_RE.test(s);

// ------------------------------------------------------------------ environment

/**
 * Variables that tie a process to the Claude Code session it was started from. The office server is usually
 * started from inside Claude Code (/claude-office:office), so a floor launched with them would think it is a
 * nested child of that session (and, for one, not save its own transcript). User configuration such as
 * CLAUDE_CONFIG_DIR, CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_* or CLAUDE_CODE_USE_BEDROCK is kept.
 */
const SESSION_VARS = new Set([
  "CLAUDECODE",
  "CLAUDE_PID",
  "CLAUDE_EFFORT",
  "CLAUDE_PROJECT_DIR",
  "CLAUDE_ENV_FILE",
  "CLAUDE_AGENT_SDK_VERSION",
  "AI_AGENT",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_SSE_PORT",
  "CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING",
  "CLAUDE_CODE_QUESTION_PREVIEW_FORMAT",
  "CLAUDE_CODE_ENABLE_TASKS",
  "CLAUDE_CODE_EMIT_STARTUP_TIMING",
]);
const SESSION_PATTERN = /^CLAUDE_CODE_(SESSION|CHILD|MESSAGING|STARTUP|IDE|ACTION|REMOTE_SESSION)/;

export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!SESSION_VARS.has(k.toUpperCase()) && !SESSION_PATTERN.test(k.toUpperCase())) out[k] = v;
  return out;
}

// ------------------------------------------------------------------ validation and arguments

export function validateLaunch(req: LaunchRequest): string | null {
  if (!req.cwd || typeof req.cwd !== "string") return "pick a project folder";
  const abs = path.resolve(req.cwd);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return `folder not found: ${abs}`;
  if (req.agent && !/^[a-z0-9][a-z0-9:-]{0,120}$/.test(req.agent)) return "invalid agent name";
  if (req.model && !/^[\w.[\]-]{1,80}$/.test(req.model)) return "invalid model name";
  if (req.permissionMode && !(PERMISSION_MODES as readonly string[]).includes(req.permissionMode)) return "invalid permission mode";
  if (typeof req.worktree === "string" && req.worktree && !/^[\w.-]{1,60}$/.test(req.worktree)) return "worktree name may use letters, digits, dot, dash and underscore";
  if (req.prompt && req.prompt.length > 20_000) return "the first task is too long";
  if (req.name && req.name.length > 60) return "floor name is too long";
  return null;
}

/** Arguments for `claude`, in order. Nothing here goes through a shell. */
export function buildClaudeArgs(
  req: LaunchRequest & { agentFlag?: string | null },
  sessionId: string,
  opts: { pluginDir?: string; resume?: boolean } = {},
): string[] {
  const args: string[] = opts.resume ? ["--resume", sessionId] : ["--session-id", sessionId];
  if (req.name && !opts.resume) args.push("--name", req.name);
  if (req.agentFlag) args.push("--agent", req.agentFlag);
  if (req.model) args.push("--model", req.model);
  if (req.permissionMode && req.permissionMode !== "default") args.push("--permission-mode", req.permissionMode);
  if (req.worktree && !opts.resume) {
    if (typeof req.worktree === "string") args.push("--worktree", req.worktree);
    else args.push("--worktree");
  }
  if (opts.pluginDir) args.push("--plugin-dir", opts.pluginDir);
  const prompt = req.prompt?.trim();
  if (prompt && !opts.resume) {
    // A task that starts with "-" would be read as a flag.
    if (prompt.startsWith("-")) args.push("--");
    args.push(prompt);
  }
  return args;
}

// ------------------------------------------------------------------ terminals

const safeTitle = (s: string) => s.replace(/[;"&|<>^%`$\\\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Claude Office";
/** Quote for a POSIX shell. */
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** Quote for an AppleScript string literal. */
const asq = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** The command that opens a terminal running `node cli.mjs run-floor <id>` in `cwd`. Pure, for testing. */
export function terminalCommand(t: TerminalInfo, p: { node: string; cli: string; sessionId: string; cwd: string; title: string }): TerminalCommand {
  const title = safeTitle(p.title);
  switch (t.id) {
    case "windows-terminal":
      // One "claude-office" window, a tab per floor. ";" separates wt commands, so escape it in the folder.
      return {
        command: "wt.exe",
        args: ["-w", "claude-office", "new-tab", "--title", title, "--suppressApplicationTitle", "--tabColor", "#f97316", "-d", p.cwd.replace(/;/g, "\\;"), p.node, p.cli, "run-floor", p.sessionId],
      };
    case "cmd": {
      const q = (s: string) => `"${s.replace(/"/g, "")}"`;
      return {
        command: "cmd.exe",
        args: ["/d", "/s", "/c", `"start ${q(title)} /D ${q(p.cwd)} ${q(p.node)} ${q(p.cli)} run-floor ${p.sessionId}"`],
        verbatim: true,
      };
    }
    case "terminal-app": {
      const script = `cd ${shq(p.cwd)} && ${shq(p.node)} ${shq(p.cli)} run-floor ${p.sessionId}`;
      return { command: "osascript", args: ["-e", `tell application "Terminal" to do script ${asq(script)}`, "-e", 'tell application "Terminal" to activate'] };
    }
    case "linux": {
      const run = [p.node, p.cli, "run-floor", p.sessionId];
      const prog = t.program ?? "x-terminal-emulator";
      if (prog === "gnome-terminal") return { command: prog, args: ["--title", title, `--working-directory=${p.cwd}`, "--", ...run] };
      if (prog === "konsole") return { command: prog, args: ["--workdir", p.cwd, "-e", ...run] };
      if (prog === "xfce4-terminal") return { command: prog, args: ["--title", title, "--working-directory", p.cwd, "-x", ...run] };
      if (prog === "kitty") return { command: prog, args: ["--title", title, "--directory", p.cwd, ...run] };
      if (prog === "wezterm") return { command: prog, args: ["start", "--cwd", p.cwd, "--", ...run] };
      return { command: prog, args: ["-e", ...run] };
    }
    default:
      throw new Error("no terminal found to open");
  }
}

function onPath(program: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(process.platform === "win32" ? "where" : "which", [program], { windowsHide: true }, (err) => resolve(!err));
  });
}

let terminalCache: TerminalInfo | null = null;
export async function detectTerminal(): Promise<TerminalInfo> {
  if (terminalCache) return terminalCache;
  if (process.platform === "win32") {
    terminalCache = (await onPath("wt.exe")) ? { id: "windows-terminal", label: "Windows Terminal" } : { id: "cmd", label: "Command Prompt" };
  } else if (process.platform === "darwin") {
    terminalCache = { id: "terminal-app", label: "Terminal" };
  } else {
    terminalCache = { id: "none", label: "no terminal found" };
    for (const prog of ["x-terminal-emulator", "gnome-terminal", "konsole", "xfce4-terminal", "kitty", "wezterm", "alacritty", "xterm"]) {
      if (await onPath(prog)) {
        terminalCache = { id: "linux", label: prog, program: prog };
        break;
      }
    }
  }
  return terminalCache;
}

// ------------------------------------------------------------------ plugin + agents

export interface PluginEntry {
  id: string;
  enabled?: boolean;
  installPath?: string;
}

let pluginCache: { at: number; list: PluginEntry[] } | null = null;
/** Claude Code's installed plugins (`claude plugin list --json`), cached for a minute. Empty if the CLI can't be run. */
export function listPlugins(): Promise<PluginEntry[]> {
  if (pluginCache && Date.now() - pluginCache.at < 60_000) return Promise.resolve(pluginCache.list);
  const parse = (stdout: string): PluginEntry[] => {
    try {
      const list = JSON.parse(stdout);
      return Array.isArray(list) ? list.filter((p) => p && typeof p.id === "string") : [];
    } catch {
      return [];
    }
  };
  const opts = { windowsHide: true, timeout: 20_000 };
  return new Promise((resolve) => {
    const done = (list: PluginEntry[]) => {
      pluginCache = { at: Date.now(), list };
      resolve(list);
    };
    execFile("claude", ["plugin", "list", "--json"], opts, (err, stdout) => {
      if (!err) return done(parse(stdout));
      // npm installs of Claude Code on Windows are a .cmd shim, which only cmd.exe can run.
      if ((err as NodeJS.ErrnoException).code === "ENOENT" && process.platform === "win32") {
        return execFile("cmd.exe", ["/d", "/s", "/c", "claude plugin list --json"], opts, (err2, out2) => done(err2 ? [] : parse(out2)));
      }
      done([]);
    });
  });
}

/** Is claude-office installed in Claude Code (so new sessions load it without --plugin-dir)? */
export async function isPluginInstalled(): Promise<boolean> {
  return (await listPlugins()).some((p) => p.id.split("@")[0] === "claude-office" && p.enabled !== false);
}

/**
 * Turn a roster id into the --agent value Claude Code knows: built-in agents come from the plugin
 * ("claude-office:<id>"); custom agents must have been synced to ~/.claude/agents or the project.
 */
export function agentFlagFor(agent: string | null | undefined, ctx: { builtInIds: string[]; userIds: string[]; cwd: string }): string | null {
  if (!agent) return null;
  if (agent.includes(":")) return agent;
  const synced = [path.join(claudeDir, "agents", `${agent}.md`), path.join(path.resolve(ctx.cwd), ".claude", "agents", `${agent}.md`)].some((f) => fs.existsSync(f));
  if (ctx.userIds.includes(agent)) {
    if (synced) return agent;
    if (ctx.builtInIds.includes(agent)) return `claude-office:${agent}`;
    throw new Error(`"${agent}" is not in Claude Code yet: open the Roster and use "Sync to Claude Code" first`);
  }
  if (ctx.builtInIds.includes(agent)) return `claude-office:${agent}`;
  if (synced) return agent;
  throw new Error(`unknown agent "${agent}"`);
}

// ------------------------------------------------------------------ launch

export interface LaunchResult {
  sessionId: string;
  terminal: TerminalInfo;
  args: string[];
}

export interface LaunchDeps {
  /** Opens the terminal; replaced in tests. */
  open?: (cmd: TerminalCommand, cwd: string) => Promise<void>;
  terminal?: () => Promise<TerminalInfo>;
  pluginInstalled?: () => Promise<boolean>;
  /** Installed plugins (for their skills); replaced in tests. */
  plugins?: () => Promise<PluginEntry[]>;
}

export async function openTerminal(cmd: TerminalCommand, cwd: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd.command, cmd.args, { cwd, detached: true, stdio: "ignore", windowsHide: false, windowsVerbatimArguments: cmd.verbatim, env: cleanEnv(process.env) });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

/** Save the launch spec and open a terminal that starts Claude Code with it. */
export async function launchFloor(
  req: LaunchRequest & { agentFlag: string | null; title: string },
  opts: { sessionId?: string; resume?: boolean },
  deps: LaunchDeps = {},
): Promise<LaunchResult> {
  const sessionId = opts.sessionId ?? crypto.randomUUID();
  const terminal = await (deps.terminal ?? detectTerminal)();
  if (terminal.id === "none") throw new Error("no terminal program found; install one (for example gnome-terminal or xterm)");
  const installed = await (deps.pluginInstalled ?? isPluginInstalled)();
  const args = buildClaudeArgs(req, sessionId, { resume: opts.resume, pluginDir: installed ? undefined : pluginRoot });
  const cwd = path.resolve(req.cwd);
  const spec: LaunchSpec = { sessionId, cwd, title: req.title, args, createdAt: Date.now() };
  writeFileAtomic(specPath(sessionId), JSON.stringify(spec, null, 2));
  const cmd = terminalCommand(terminal, { node: process.execPath, cli: path.join(pluginRoot, "dist", "cli.mjs"), sessionId, cwd, title: req.title });
  await (deps.open ?? openTerminal)(cmd, cwd);
  return { sessionId, terminal, args };
}

// ------------------------------------------------------------------ native folder picker

/** Show the operating system's folder picker. Resolves to the chosen folder, or null if cancelled. */
export function pickFolder(): Promise<string | null> {
  return pickPath("folder", "Project folder for the new floor");
}

/** Show the operating system's file picker. Resolves to the chosen file, or null if cancelled. */
export function pickFile(title = "Choose a file"): Promise<string | null> {
  return pickPath("file", title);
}

function pickPath(kind: "folder" | "file", title: string): Promise<string | null> {
  const run = (command: string, args: string[]) =>
    new Promise<string | null>((resolve) => {
      execFile(command, args, { timeout: 10 * 60_000, windowsHide: true, encoding: "utf8" }, (err, stdout) => resolve(err ? null : stdout.trim() || null));
    });
  const safeTitle = title.replace(/['"]/g, "");
  if (process.platform === "win32") {
    const dialog =
      kind === "folder"
        ? ["$d = New-Object System.Windows.Forms.FolderBrowserDialog", `$d.Description = '${safeTitle}'`, "$d.ShowNewFolderButton = $true", "$pick = { $d.SelectedPath }"]
        : ["$d = New-Object System.Windows.Forms.OpenFileDialog", `$d.Title = '${safeTitle}'`, "$pick = { $d.FileName }"];
    const ps = [
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
      "Add-Type -AssemblyName System.Windows.Forms",
      "$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }",
      ...dialog,
      "if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write((& $pick)) }",
    ].join("; ");
    return run("powershell.exe", ["-NoProfile", "-STA", "-Command", ps]);
  }
  if (process.platform === "darwin") return run("osascript", ["-e", `POSIX path of (choose ${kind} with prompt "${safeTitle}")`]);
  return run("zenity", ["--file-selection", ...(kind === "folder" ? ["--directory"] : []), `--title=${safeTitle}`]);
}
