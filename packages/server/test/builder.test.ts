// The builder endpoint: runs `claude -p` (faked here) with no tools, hooks off and a JSON schema, then
// cleans the draft against what exists. Drafting sessions never become floors; Stop ends the run.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "office-builder-home-"));
process.env.CLAUDE_OFFICE_HOME = home;
process.env.CLAUDE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "office-builder-claude-"));
process.env.CLAUDE_OFFICE_PLUGIN_ROOT = path.resolve(__dirname, "../../../plugins/claude-office");
process.env.CLAUDE_OFFICE_BUILTIN_ROSTER = path.resolve(__dirname, "../../../roster");

const { createOfficeServer } = await import("../src/server.ts");
const PORT = 47600 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${PORT}`;

let next: (args: string[], input: string, signal?: AbortSignal) => Promise<string> = async () => "{}";
const seen: Array<{ args: string[]; input: string; cwd: string }> = [];
const office = createOfficeServer({
  port: PORT,
  log: () => {},
  launchDeps: { plugins: async () => [] },
  claudeRunner: async (args, input, opts) => {
    seen.push({ args, input, cwd: opts.cwd });
    return next(args, input, opts.signal);
  },
});
const auth = { "x-office-token": office.token, "content-type": "application/json" };
const draft = (body: unknown, signal?: AbortSignal) => fetch(`${base}/api/builder/draft`, { method: "POST", headers: auth, body: JSON.stringify(body), signal });
const answer = (structured: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", structured_output: structured, ...extra });

beforeAll(() => office.listen());
afterAll(async () => {
  await office.close();
  fs.rmSync(home, { recursive: true, force: true });
});

const context = { roster: [{ id: "engineer", displayName: "Engineer", abstract: true }], rooms: [{ id: "data-room", name: "Data Room" }], builtInTools: ["Read", "Edit", "Write"] };

describe("drafting an agent", () => {
  it("runs Claude Code headless with no tools, no hooks and a schema, and cleans the draft", async () => {
    next = async () =>
      answer({
        note: "Based on Engineer.",
        agent: {
          displayName: "Postgres Migrator", id: "Postgres Migrator", extends: "engineer", description: "Writes migrations.", kind: "worker", room: "nowhere", color: "purple",
          model: "haiku", effort: "", toolsAdd: ["mcp__postgres__query"], toolsRemove: ["Write"], skills: [], mcpServers: ["postgres"], isolation: true, permissionMode: "", prompt: "Every migration ships with a rollback.",
        },
        reasons: { model: "You asked for Haiku.", toolsRemove: "Read-only on main.", prompt: "" },
      });
    const res = await draft({ kind: "agent", messages: [{ role: "user", text: "A data engineer who writes Postgres migrations" }], context });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.draft).toEqual({
      id: "postgres-migrator", displayName: "Postgres Migrator", extends: "engineer", description: "Writes migrations.", kind: "worker", color: "purple", model: "haiku",
      tools: { add: ["mcp__postgres__query"], remove: ["Write"] }, mcpServers: ["postgres"], isolation: "worktree", prompt: "Every migration ships with a rollback.",
    });
    expect(body.reasons).toEqual({ model: "You asked for Haiku.", toolsRemove: "Read-only on main." });
    expect(body.note).toBe("Based on Engineer.");

    const { args, input, cwd } = seen[seen.length - 1];
    const flag = (name: string) => args[args.indexOf(name) + 1];
    expect(args[0]).toBe("-p");
    expect(flag("--tools")).toBe("");
    expect(flag("--model")).toBe("opus");
    expect(JSON.parse(fs.readFileSync(flag("--settings"), "utf8"))).toEqual({ disableAllHooks: true });
    expect(fs.readFileSync(flag("--system-prompt-file"), "utf8")).toContain("agent");
    // Nothing cmd.exe would expand or split on, for an npm install of Claude Code on Windows.
    for (const a of args) expect(a).not.toMatch(/[&|<>^%\r\n]/);
    expect(JSON.parse(flag("--json-schema")).required).toEqual(["note", "agent", "reasons"]);
    expect(args).toContain("--no-session-persistence");
    expect(input).toContain("A data engineer who writes Postgres migrations");
    expect(input).toContain('"id":"engineer"');
    expect(cwd).toBe(path.join(home, "builder"));
  });

  it("drops a parent that doesn't exist and reports Claude's own errors", async () => {
    next = async () => answer({ note: "", agent: { displayName: "X", id: "x", extends: "ghost", description: "d", kind: "worker", room: "", color: "", model: "", effort: "", toolsAdd: [], toolsRemove: [], skills: [], mcpServers: [], isolation: false, permissionMode: "", prompt: "" }, reasons: {} });
    expect((await (await draft({ kind: "agent", messages: [{ role: "user", text: "x" }], context })).json()).draft.extends).toBeUndefined();
    next = async () => JSON.stringify({ type: "result", is_error: true, result: "Credit balance is too low" });
    const res = await draft({ kind: "agent", messages: [{ role: "user", text: "x" }], context });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/Credit balance/);
  });

  it("never turns a drafting session into a floor", async () => {
    next = async (args) => {
      const sid = args[args.indexOf("--session-id") + 1];
      await fetch(`${base}/hook/event`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session_id: sid, cwd: home, hook_event_name: "UserPromptSubmit", prompt: "draft" }) });
      return answer({ note: "", skill: { name: "release-notes", description: "When asked for release notes", instructions: "# Release notes\n1. List merged PRs.", allowedTools: ["Read"], shouldTrigger: ["Draft notes for v2.4"], shouldNotTrigger: ["Write the PR description"] }, reasons: {} });
    };
    const res = await draft({ kind: "skill", messages: [{ role: "user", text: "release notes" }] });
    expect((await res.json()).draft).toMatchObject({ name: "release-notes", shouldNotTrigger: ["Write the PR description"] });
    const { state } = await (await fetch(`${base}/api/bootstrap`, { headers: auth })).json();
    expect(Object.keys(state.floors)).toEqual([]);
  });

  it("stops the run when the EM presses Stop", async () => {
    let aborted = false;
    next = (_a, _i, signal) =>
      new Promise((_, reject) =>
        signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("stopped"));
        }),
      );
    const ctrl = new AbortController();
    const pending = draft({ kind: "skill", messages: [{ role: "user", text: "x" }] }, ctrl.signal).catch(() => null);
    await new Promise((r) => setTimeout(r, 150));
    ctrl.abort();
    await pending;
    await new Promise((r) => setTimeout(r, 100));
    expect(aborted).toBe(true);
  });
});
