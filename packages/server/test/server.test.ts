// End-to-end over real HTTP: replay recorded hooks, then hold a permission until the EM approves it via the API.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "claude-office-test-"));
const claudeHome = fs.mkdtempSync(path.join(os.tmpdir(), "claude-config-test-"));
process.env.CLAUDE_OFFICE_HOME = home;
process.env.CLAUDE_CONFIG_DIR = claudeHome;
process.env.CLAUDE_OFFICE_PLUGIN_ROOT = path.resolve(__dirname, "../../../plugins/claude-office");
process.env.CLAUDE_OFFICE_BUILTIN_ROSTER = path.resolve(__dirname, "../../../roster");

const { createOfficeServer } = await import("../src/server.ts");
const PORT = 47900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${PORT}`;
const opened: Array<{ command: string; args: string[] }> = [];
const office = createOfficeServer({
  port: PORT,
  log: () => {},
  livenessMs: 100,
  launchDeps: {
    open: async (cmd) => void opened.push(cmd),
    terminal: async () => ({ id: "windows-terminal", label: "Windows Terminal" }),
    pluginInstalled: async () => false,
  },
});
const auth = { "x-office-token": office.token, "content-type": "application/json" };

const fixture = (name: string) =>
  fs
    .readFileSync(path.resolve(__dirname, `../../../fixtures/${name}.ndjson`), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

const postHook = (route: string, body: unknown) => fetch(`${base}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(() => office.listen());
afterAll(async () => {
  await office.close();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(claudeHome, { recursive: true, force: true });
});

describe("office server", () => {
  it("answers health without a token but protects the API", async () => {
    expect(await (await fetch(`${base}/api/health`)).json()).toMatchObject({ ok: true, name: "claude-office" });
    expect((await fetch(`${base}/api/bootstrap`)).status).toBe(401);
    expect((await fetch(`${base}/api/bootstrap`, { headers: { "x-office-token": "nope" } })).status).toBe(401);
  });

  it("rejects hook calls from a browser page", async () => {
    const res = await fetch(`${base}/hook/event`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: "{}" });
    expect(res.status).toBe(403);
  });

  it("builds a floor from recorded hook events", async () => {
    for (const raw of fixture("subagent-explore-and-write").filter((r) => r.hook_event_name !== "PermissionRequest")) {
      expect((await postHook("/hook/event", raw)).status).toBe(204);
    }
    const boot = await (await fetch(`${base}/api/bootstrap`, { headers: auth })).json();
    const floors = Object.values(boot.state.floors) as any[];
    expect(floors.map((f) => f.name)).toContain("sample");
    const agents = Object.values(boot.state.agents) as any[];
    expect(agents.some((a) => a.role === "explore" && a.status === "done")).toBe(true);
    expect(boot.layouts.some((l: any) => l.id === "default")).toBe(true);
  });

  it("holds a permission request until the EM approves it in the office", async () => {
    const raw = fixture("approve-write").find((r) => r.hook_event_name === "PermissionRequest");
    const pending = postHook("/hook/permission", raw);
    let item: any;
    for (let i = 0; i < 50 && !item; i++) {
      await new Promise((r) => setTimeout(r, 20));
      item = (await (await fetch(`${base}/api/bootstrap`, { headers: auth })).json()).state.inbox[0];
    }
    expect(item).toMatchObject({ kind: "permission", toolName: "Write" });
    const decide = await fetch(`${base}/api/inbox/${item.id}`, { method: "POST", headers: auth, body: JSON.stringify({ action: "allow" }) });
    expect(decide.status).toBe(200);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
  });

  it("answers 204 (no decision) when the EM is away", async () => {
    await fetch(`${base}/api/settings`, { method: "PUT", headers: auth, body: JSON.stringify({ emAway: true }) });
    const raw = fixture("approve-write").find((r) => r.hook_event_name === "PermissionRequest");
    expect((await postHook("/hook/permission", raw)).status).toBe(204);
    await fetch(`${base}/api/settings`, { method: "PUT", headers: auth, body: JSON.stringify({ emAway: false }) });
  });

  it("saves the theme settings and refuses unknown themes", async () => {
    const put = (body: unknown) => fetch(`${base}/api/settings`, { method: "PUT", headers: auth, body: JSON.stringify(body) });
    const defaults = await (await put({})).json();
    expect(defaults).toMatchObject({ theme: "modern", themedNames: true, ambient: false });
    expect(await (await put({ theme: "vikings", themedNames: false, ambient: true })).json()).toMatchObject({ theme: "vikings", themedNames: false, ambient: true });
    expect((await put({ theme: "steampunk" })).status).toBe(400);
    const saved = JSON.parse(fs.readFileSync(path.join(home, "settings.json"), "utf8"));
    expect(saved).toMatchObject({ theme: "vikings", themedNames: false, ambient: true });
    await put({ theme: "modern", themedNames: true, ambient: false });
  });

  it("saves a custom agent, previews it and syncs it to Claude Code", async () => {
    const template = { id: "data-engineer-plus", displayName: "Data Engineer+", extends: "data-engineer", description: "Data work with extra care.", tools: { add: ["WebFetch"] } };
    const preview = await (await fetch(`${base}/api/roster/preview`, { method: "POST", headers: auth, body: JSON.stringify({ template }) })).json();
    expect(preview.errors).toEqual([]);
    expect(preview.markdown).toContain("name: data-engineer-plus");
    expect(preview.markdown).toContain("WebFetch");
    expect(preview.resolved.chain).toEqual(["engineer", "data-engineer", "data-engineer-plus"]);

    expect((await fetch(`${base}/api/roster/data-engineer-plus`, { method: "PUT", headers: auth, body: JSON.stringify({ template }) })).status).toBe(200);
    const sync = await (await fetch(`${base}/api/roster/sync`, { method: "POST", headers: auth, body: JSON.stringify({ target: "user" }) })).json();
    expect(sync.written.map((f: string) => path.basename(f))).toEqual(["data-engineer-plus.md"]);
    expect(fs.readFileSync(path.join(claudeHome, "agents", "data-engineer-plus.md"), "utf8")).toContain("# Generated by Claude Office");

    // A hand-written agent with the same name is never overwritten.
    fs.writeFileSync(path.join(claudeHome, "agents", "data-engineer-plus.md"), "---\nname: data-engineer-plus\ndescription: mine\n---\nhand written");
    const again = await (await fetch(`${base}/api/roster/sync`, { method: "POST", headers: auth, body: JSON.stringify({ target: "user" }) })).json();
    expect(again.skipped).toHaveLength(1);
  });

  it("launches a floor in a terminal, shows it at once and reopens it after it closes", async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "office-project-"));
    const res = await fetch(`${base}/api/floors/launch`, { method: "POST", headers: auth, body: JSON.stringify({ cwd: project, name: "REV-7", prompt: 'add "x"; test it' }) });
    expect(res.status).toBe(200);
    const { sessionId, terminal } = await res.json();
    expect(terminal).toBe("Windows Terminal");
    expect(opened.at(-1)!.args.slice(-2)).toEqual(["run-floor", sessionId]);

    const spec = JSON.parse(fs.readFileSync(path.join(home, "launch", `${sessionId}.json`), "utf8"));
    expect(spec.args).toEqual(["--session-id", sessionId, "--name", "REV-7", "--agent", "claude-office:tech-lead", "--plugin-dir", process.env.CLAUDE_OFFICE_PLUGIN_ROOT, 'add "x"; test it']);

    const boot = async () => (await (await fetch(`${base}/api/bootstrap`, { headers: auth })).json()).state;
    let st = await boot();
    expect(st.floors[sessionId]).toMatchObject({ name: "REV-7", named: true, launch: { state: "starting", agent: "claude-office:tech-lead" } });
    expect((await boot()).floors[sessionId]).toBeDefined();
    expect((await (await fetch(`${base}/api/settings`, { method: "PUT", headers: auth, body: "{}" })).json()).recentFolders[0]).toBe(path.resolve(project));

    // The launcher in the terminal reports in; hooks from that session land on the same floor.
    await fetch(`${base}/api/floors/${sessionId}/launch-status`, { method: "POST", headers: auth, body: JSON.stringify({ state: "running" }) });
    const transcript = path.join(project, "transcript.jsonl");
    fs.writeFileSync(transcript, "{}\n");
    await postHook("/hook/event", { session_id: sessionId, cwd: project, transcript_path: transcript, hook_event_name: "UserPromptSubmit", prompt: 'add "x"; test it' });
    st = await boot();
    expect(st.floors[sessionId].launch.state).toBe("running");
    expect(Object.keys(st.floors).filter((k) => k === sessionId)).toHaveLength(1);
    expect((await fetch(`${base}/api/floors/${sessionId}/reopen`, { method: "POST", headers: auth })).status).toBe(409);

    await postHook("/hook/event", { session_id: sessionId, cwd: project, hook_event_name: "SessionEnd", reason: "other" });
    // (this floor had a conversation, so Reopen resumes it)
    const reopen = await fetch(`${base}/api/floors/${sessionId}/reopen`, { method: "POST", headers: auth });
    expect(reopen.status).toBe(200);
    const respec = JSON.parse(fs.readFileSync(path.join(home, "launch", `${sessionId}.json`), "utf8"));
    expect(respec.args.slice(0, 4)).toEqual(["--resume", sessionId, "--agent", "claude-office:tech-lead"]);
    expect((await boot()).floors[sessionId].launch.state).toBe("starting");
  });

  it("refuses launches into missing folders or with agents Claude Code doesn't have", async () => {
    const bad = await fetch(`${base}/api/floors/launch`, { method: "POST", headers: auth, body: JSON.stringify({ cwd: path.join(home, "nope") }) });
    expect(bad.status).toBe(400);
    const unsynced = await fetch(`${base}/api/floors/launch`, { method: "POST", headers: auth, body: JSON.stringify({ cwd: home, agent: "nobody-here" }) });
    expect(unsynced.status).toBe(400);
    expect((await unsynced.json()).error).toMatch(/unknown agent/);
  });

  it("puts the lead at their desk at once and closes the floor when its terminal goes away", async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "office-project-"));
    const { sessionId } = await (await fetch(`${base}/api/floors/launch`, { method: "POST", headers: auth, body: JSON.stringify({ cwd: project, prompt: "ship it" }) })).json();
    const boot = async () => (await (await fetch(`${base}/api/bootstrap`, { headers: auth })).json()).state;
    let st = await boot();
    expect(st.floors[sessionId].lastPrompt).toBe("ship it");
    expect(st.agents[`${sessionId}:main`]).toMatchObject({ role: "tech-lead", status: "idle", bubble: "starting in the terminal" });
    // A launcher pid that is not alive: the liveness check marks the floor closed.
    await fetch(`${base}/api/floors/${sessionId}/launch-status`, { method: "POST", headers: auth, body: JSON.stringify({ state: "running", pid: 2147483646 }) });
    await new Promise((r) => setTimeout(r, 400));
    st = await boot();
    expect(st.floors[sessionId].launch.state).toBe("closed");
    expect(st.floors[sessionId].endedAt).toBeDefined();
  });

  it("reopens a floor that never had a conversation as a fresh session with the same id", async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "office-project-"));
    const { sessionId } = await (await fetch(`${base}/api/floors/launch`, { method: "POST", headers: auth, body: JSON.stringify({ cwd: project, name: "quiet" }) })).json();
    await fetch(`${base}/api/floors/${sessionId}/launch-status`, { method: "POST", headers: auth, body: JSON.stringify({ state: "closed" }) });
    expect((await fetch(`${base}/api/floors/${sessionId}/reopen`, { method: "POST", headers: auth })).status).toBe(200);
    const spec = JSON.parse(fs.readFileSync(path.join(home, "launch", `${sessionId}.json`), "utf8"));
    expect(spec.args.slice(0, 4)).toEqual(["--session-id", sessionId, "--name", "quiet"]);
  });
});
