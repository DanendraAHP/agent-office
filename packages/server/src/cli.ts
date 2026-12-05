// `agent-office` command line (bundled to <plugin>/dist/cli.mjs, on Claude Code's Bash PATH via bin/).
import { spawn } from "node:child_process";
import fs from "node:fs";
import { OFFICE_PORT, OFFICE_VERSION } from "@agent-office/shared";
import { runDemo } from "./demo.ts";
import { cleanEnv, isSessionId, specPath, type LaunchSpec } from "./launcher.ts";
import { paths } from "./paths.ts";
import { getOrCreateToken, initDataDir, loadRoster } from "./store.ts";
import { agentsDirFor, syncAgents } from "./sync.ts";
import { officeEnv } from "@agent-office/shared/home";

const port = Number(officeEnv("PORT") ?? OFFICE_PORT);
const base = `http://127.0.0.1:${port}`;
const [, , cmd = "help", ...rest] = process.argv;
const flag = (name: string) => rest.includes(name);
const option = (name: string) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
};

async function health(): Promise<{ ok: boolean; version?: string; pid?: number; pending?: number } | null> {
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    const body = (await res.json()) as { name?: string; ok?: boolean };
    // An office started before the rename still answers as "claude-office".
    return body.name === "agent-office" || body.name === "claude-office" ? (body as never) : null;
  } catch {
    return null;
  }
}

const officeUrl = () => `${base}/?t=${getOrCreateToken()}`;

function openBrowser(url: string) {
  const [command, args] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  try {
    spawn(command, args as string[], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    return true;
  } catch {
    return false;
  }
}

async function start() {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 20) {
    console.error(`Agent Office needs Node.js 20 or newer (found ${process.versions.node}). Install it from https://nodejs.org and try again.`);
    process.exit(1);
  }
  initDataDir();
  let h = await health();
  if (!h) {
    if (!fs.existsSync(paths.server)) {
      console.error(`The office server is missing at ${paths.server}. Reinstall the plugin, or run "npm run build" in the repository.`);
      process.exit(1);
    }
    const out = fs.openSync(paths.log, "a");
    const child = spawn(process.execPath, [paths.server], { detached: true, stdio: ["ignore", out, out], windowsHide: true, env: cleanEnv(process.env) });
    child.unref();
    for (let i = 0; i < 40 && !h; i++) {
      await new Promise((r) => setTimeout(r, 150));
      h = await health();
    }
    if (!h) {
      console.error(`The office did not start. See the log: ${paths.log}`);
      process.exit(1);
    }
    console.log(`Started the office (pid ${h.pid}).`);
  } else {
    console.log(`The office is already running (pid ${h.pid}).`);
  }
  const url = officeUrl();
  if (!flag("--no-open")) openBrowser(url);
  console.log(`Office: ${url}`);
}

async function stop() {
  const h = await health();
  if (!h) return console.log("The office is not running.");
  await fetch(`${base}/api/shutdown`, { method: "POST", headers: { "x-office-token": getOrCreateToken() } }).catch(() => null);
  console.log("Stopped the office.");
}

async function status() {
  const h = await health();
  if (!h) return console.log(`The office is not running. Start it with: agent-office start`);
  console.log(`The office is running: version ${h.version}, pid ${h.pid}, ${h.pending ?? 0} open approval(s), ${base}`);
}

function sync() {
  const roster = loadRoster();
  const projectDir = option("--project");
  const all = flag("--all");
  const builtIn = new Set(roster.builtInIds);
  const userIds = new Set(roster.templates.filter((t) => !t.builtIn).map((t) => t.id));
  const agents = Object.values(roster.resolved).filter((a) => all || userIds.has(a.id) || !builtIn.has(a.id));
  const dir = agentsDirFor(projectDir ? "project" : "user", projectDir);
  const r = syncAgents(agents, dir, { prune: true });
  for (const [id, errs] of Object.entries(roster.errors)) console.warn(`! ${id}: ${errs.join("; ")}`);
  console.log(`Synced to ${r.dir}: ${r.written.length} written, ${r.unchanged.length} unchanged, ${r.removed.length} removed.`);
  for (const s of r.skipped) console.log(`  skipped (not made by Agent Office): ${s}`);
  if (!agents.length) console.log("No custom agents yet. Built-in agents already come with the plugin; use --all to copy them too.");
}

/** Runs inside the terminal the office opened: start Claude Code for one floor and report back. */
async function runFloor() {
  const id = rest[0] ?? "";
  if (!isSessionId(id)) throw new Error("run-floor needs a floor session id");
  const spec = JSON.parse(fs.readFileSync(specPath(id), "utf8")) as LaunchSpec;
  const report = (state: "running" | "failed" | "closed", error?: string) =>
    fetch(`${base}/api/floors/${id}/launch-status`, {
      method: "POST",
      headers: { "x-office-token": getOrCreateToken(), "content-type": "application/json" },
      body: JSON.stringify({ state, error, pid: process.pid }),
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);
  const waitForEnter = (msg: string) =>
    new Promise<void>((resolve) => {
      console.log(msg);
      process.stdin.resume();
      process.stdin.once("data", () => resolve());
    });

  process.stdout.write(`]0;${spec.title}`);
  console.log(`[38;5;208mAgent Office[0m · floor [1m${spec.title}[0m · ${spec.cwd}
`);
  // Ctrl+C belongs to Claude Code (it interrupts the current turn); this launcher must not die from it.
  process.on("SIGINT", () => {});

  const env = cleanEnv(process.env);
  const start = (useShell: boolean) =>
    useShell
      ? spawn("claude", spec.args.map((a) => `"${a.replace(/"/g, '""')}"`), { cwd: spec.cwd, stdio: "inherit", shell: true, env })
      : spawn("claude", spec.args, { cwd: spec.cwd, stdio: "inherit", env });

  await new Promise<void>((resolve) => {
    const attach = (child: ReturnType<typeof spawn>, usedShell: boolean) => {
      child.once("spawn", () => void report("running"));
      child.once("error", async (e: NodeJS.ErrnoException) => {
        // npm installs of Claude Code are a .cmd shim on Windows, which needs a shell.
        if (e.code === "ENOENT" && process.platform === "win32" && !usedShell) return attach(start(true), true);
        await report("failed", e.code === "ENOENT" ? "claude was not found on the PATH" : e.message);
        await waitForEnter(`
Could not start Claude Code: ${e.code === "ENOENT" ? "the claude command was not found on your PATH" : e.message}.
Press Enter to close.`);
        resolve();
      });
      child.once("exit", async (code) => {
        await report("closed", code ? `Claude Code exited with code ${code}` : undefined);
        if (code) await waitForEnter(`
Claude Code exited with code ${code}. Press Enter to close.`);
        process.exitCode = code ?? 0;
        resolve();
      });
    };
    attach(start(false), false);
  });
  process.exit(process.exitCode ?? 0);
}

function help() {
  console.log(`agent-office ${OFFICE_VERSION}

Usage: agent-office <command>

  start [--no-open]     Start the office server (if needed) and open it in your browser
  open                  Open the office in your browser
  url                   Print the office URL (contains your private access token)
  status                Show whether the office is running
  stop                  Stop the office server
  sync [--project DIR] [--all]
                        Write your custom agents to ~/.claude/agents (or DIR/.claude/agents)
  demo [--minutes N]    Fill the office with example floors (no Claude session, no tokens)

Data folder: ${paths.log.replace(/server\.log$/, "")}`);
}

const commands: Record<string, () => unknown> = {
  start,
  stop,
  status,
  sync,
  help,
  open: async () => {
    if (!(await health())) return start();
    openBrowser(officeUrl());
    console.log(`Office: ${officeUrl()}`);
  },
  url: () => console.log(officeUrl()),
  demo: () => runDemo({ minutes: Number(option("--minutes") ?? 10) }),
  "run-floor": runFloor,
};

Promise.resolve((commands[cmd] ?? help)()).catch((e) => {
  console.error(`agent-office ${cmd}: ${(e as Error).message}`);
  process.exit(1);
});
