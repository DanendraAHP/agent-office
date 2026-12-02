import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { agentFlagFor, buildClaudeArgs, terminalCommand, validateLaunch } from "../src/launcher.ts";

const sid = "0f8fad5b-d9cb-469f-a165-70867728950e";
const p = { node: "C:\\Program Files\\nodejs\\node.exe", cli: "C:\\Office\\dist\\cli.mjs", sessionId: sid, cwd: "C:\\work\\my app", title: "REV-1; rm -rf" };

describe("buildClaudeArgs", () => {
  it("starts a new session with a fixed id, agent, name and first task", () => {
    const args = buildClaudeArgs({ cwd: ".", name: "REV-1", agentFlag: "claude-office:tech-lead", prompt: 'add a "date" filter; then test', model: "sonnet", permissionMode: "acceptEdits", worktree: "rev-1" }, sid, { pluginDir: "/plug" });
    expect(args).toEqual([
      "--session-id", sid, "--name", "REV-1", "--agent", "claude-office:tech-lead", "--model", "sonnet",
      "--permission-mode", "acceptEdits", "--worktree", "rev-1", "--plugin-dir", "/plug", 'add a "date" filter; then test',
    ]);
  });

  it("keeps a task that starts with a dash from being read as a flag", () => {
    expect(buildClaudeArgs({ cwd: ".", prompt: "-- fix the build" }, sid).slice(-2)).toEqual(["--", "-- fix the build"]);
  });

  it("resumes without a name, worktree or task", () => {
    expect(buildClaudeArgs({ cwd: ".", name: "x", agentFlag: "claude-office:tech-lead", prompt: "hi", worktree: true }, sid, { resume: true })).toEqual([
      "--resume", sid, "--agent", "claude-office:tech-lead",
    ]);
  });

  it("leaves out the default permission mode and plain Claude's agent", () => {
    expect(buildClaudeArgs({ cwd: ".", permissionMode: "default", agentFlag: null }, sid)).toEqual(["--session-id", sid]);
  });
});

describe("terminalCommand", () => {
  it("opens a Windows Terminal tab in the shared claude-office window", () => {
    const c = terminalCommand({ id: "windows-terminal", label: "Windows Terminal" }, p);
    expect(c.command).toBe("wt.exe");
    expect(c.args.slice(0, 3)).toEqual(["-w", "claude-office", "new-tab"]);
    expect(c.args).toContain("-d");
    expect(c.args.slice(-4)).toEqual([p.node, p.cli, "run-floor", sid]);
    // ";" would split the wt command line.
    expect(c.args[c.args.indexOf("--title") + 1]).toBe("REV-1 rm -rf");
  });

  it("falls back to cmd start with a quoted command line", () => {
    const c = terminalCommand({ id: "cmd", label: "Command Prompt" }, p);
    expect(c.verbatim).toBe(true);
    expect(c.args.at(-1)).toBe(`"start "REV-1 rm -rf" /D "C:\\work\\my app" "C:\\Program Files\\nodejs\\node.exe" "C:\\Office\\dist\\cli.mjs" run-floor ${sid}"`);
  });

  it("uses Terminal.app on macOS with shell and AppleScript quoting", () => {
    const c = terminalCommand({ id: "terminal-app", label: "Terminal" }, { ...p, cwd: "/Users/me/it's here", node: "/usr/bin/node", cli: "/opt/o/cli.mjs" });
    expect(c.command).toBe("osascript");
    expect(c.args[1]).toBe(`tell application "Terminal" to do script "cd '/Users/me/it'\\\\''s here' && '/usr/bin/node' '/opt/o/cli.mjs' run-floor ${sid}"`);
  });

  it("knows common Linux terminals", () => {
    const g = terminalCommand({ id: "linux", label: "gnome-terminal", program: "gnome-terminal" }, { ...p, cwd: "/w" });
    expect(g.args).toEqual(["--title", "REV-1 rm -rf", "--working-directory=/w", "--", p.node, p.cli, "run-floor", sid]);
    expect(terminalCommand({ id: "linux", label: "xterm", program: "xterm" }, p).args[0]).toBe("-e");
  });
});

describe("validateLaunch and agentFlagFor", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-launch-"));

  it("checks the folder and the options", () => {
    expect(validateLaunch({ cwd: dir })).toBeNull();
    expect(validateLaunch({ cwd: path.join(dir, "missing") })).toMatch(/not found/);
    expect(validateLaunch({ cwd: dir, permissionMode: "bypassPermissions" })).toMatch(/permission mode/);
    expect(validateLaunch({ cwd: dir, agent: "x; rm" })).toMatch(/agent/);
    expect(validateLaunch({ cwd: dir, worktree: "a b" })).toMatch(/worktree/);
  });

  it("maps built-in roles to the plugin namespace and requires custom agents to be synced", () => {
    const ctx = { builtInIds: ["tech-lead", "be-engineer"], userIds: ["etl-engineer"], cwd: dir };
    expect(agentFlagFor("tech-lead", ctx)).toBe("claude-office:tech-lead");
    expect(agentFlagFor(null, ctx)).toBeNull();
    expect(agentFlagFor("claude-office:qa-engineer", ctx)).toBe("claude-office:qa-engineer");
    expect(() => agentFlagFor("etl-engineer", ctx)).toThrow(/Sync to Claude Code/);
    fs.mkdirSync(path.join(dir, ".claude", "agents"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".claude", "agents", "etl-engineer.md"), "---\nname: etl-engineer\n---\n");
    expect(agentFlagFor("etl-engineer", ctx)).toBe("etl-engineer");
    expect(() => agentFlagFor("nobody", ctx)).toThrow(/unknown agent/);
  });
});

describe("cleanEnv", () => {
  it("drops the parent Claude Code session's variables but keeps user configuration", async () => {
    const { cleanEnv } = await import("../src/launcher.ts");
    const env = cleanEnv({
      PATH: "/bin",
      CLAUDECODE: "1",
      CLAUDE_CODE_SESSION_ID: "abc",
      CLAUDE_CODE_CHILD_SESSION: "1",
      CLAUDE_CODE_MESSAGING_SOCKET: "pipe-name",
      CLAUDE_CODE_ENTRYPOINT: "cli",
      CLAUDE_CONFIG_DIR: "/cfg",
      CLAUDE_CODE_OAUTH_TOKEN: "tok",
      CLAUDE_CODE_USE_BEDROCK: "1",
      ANTHROPIC_API_KEY: "key",
    });
    expect(Object.keys(env).sort()).toEqual(["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CONFIG_DIR", "PATH"]);
  });
});
