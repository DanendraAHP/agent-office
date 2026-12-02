// The Directory's catalog over HTTP: skills on disk, script tools, permission levels, and how the broker
// treats script tools by risk. Also runs the office MCP server over stdio to list and call a script tool.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as esbuild from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const home = tmp("office-catalog-home-");
const claudeHome = tmp("office-catalog-claude-");
const project = tmp("office-catalog-project-");
const pluginDir = tmp("office-catalog-plugin-");
process.env.CLAUDE_OFFICE_HOME = home;
process.env.CLAUDE_CONFIG_DIR = claudeHome;
process.env.CLAUDE_OFFICE_PLUGIN_ROOT = path.resolve(__dirname, "../../../plugins/claude-office");
process.env.CLAUDE_OFFICE_BUILTIN_ROSTER = path.resolve(__dirname, "../../../roster");

// An installed plugin with one skill.
fs.mkdirSync(path.join(pluginDir, "skills", "pdf"), { recursive: true });
fs.writeFileSync(path.join(pluginDir, "skills", "pdf", "SKILL.md"), "---\nname: pdf\ndescription: Read and fill PDF forms\n---\nUse pdftk.\n");

const { createOfficeServer } = await import("../src/server.ts");
const PORT = 47800 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${PORT}`;
const office = createOfficeServer({
  port: PORT,
  log: () => {},
  launchDeps: { plugins: async () => [{ id: "pdf-tools@market", installPath: pluginDir }] },
});
const auth = { "x-office-token": office.token, "content-type": "application/json" };
const q = `?project=${encodeURIComponent(project)}`;
const call = (method: string, route: string, body?: unknown) => fetch(`${base}/api/${route}`, { method, headers: auth, body: body === undefined ? undefined : JSON.stringify(body) });

beforeAll(() => office.listen());
afterAll(async () => {
  await office.close();
  for (const d of [home, claudeHome, project, pluginDir]) fs.rmSync(d, { recursive: true, force: true });
});

const doc = { name: "pg-migrations", description: "Use when writing a Postgres migration.", allowedTools: ["Read", "Bash"], body: "# Steps\n1. Up and down together.", extra: {} };

describe("skills", () => {
  it("lists the office's and installed plugins' skills read-only", async () => {
    const { skills } = await (await call("GET", `skills${q}`)).json();
    expect(skills.find((s: any) => s.name === "pdf")).toMatchObject({ scope: "plugin", plugin: "pdf-tools", description: "Read and fill PDF forms" });
    expect(skills.some((s: any) => s.scope === "plugin" && s.plugin === "claude-office")).toBe(true);
  });

  it("creates a skill in ~/.claude/skills, moves it to the project, attaches a file and deletes it", async () => {
    let res = await call("PUT", `skills/user/pg-migrations${q}`, { doc });
    expect(res.status).toBe(200);
    const file = path.join(claudeHome, "skills", "pg-migrations", "SKILL.md");
    expect(fs.readFileSync(file, "utf8")).toContain("allowed-tools: Read, Bash");
    expect((await call("PUT", `skills/user/pg-migrations${q}`, { doc })).status).toBe(409);

    res = await call("PUT", `skills/project/pg-migrations${q}`, { doc, from: { scope: "user", name: "pg-migrations" } });
    expect(res.status).toBe(200);
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.existsSync(path.join(project, ".claude", "skills", "pg-migrations", "SKILL.md"))).toBe(true);

    const extra = path.join(project, "rollback-test.sh");
    fs.writeFileSync(extra, "echo ok\n");
    const { skill } = await (await call("POST", `skills/project/pg-migrations/files${q}`, { source: extra })).json();
    expect(skill.files).toEqual(["rollback-test.sh"]);

    expect((await call("DELETE", `skills/project/pg-migrations${q}`)).status).toBe(200);
    expect(fs.existsSync(path.join(project, ".claude", "skills", "pg-migrations"))).toBe(false);
  });

  it("refuses bad names and plugin scope", async () => {
    expect((await call("PUT", `skills/user/Bad${q}`, { doc: { ...doc, name: "Bad" } })).status).toBe(400);
    expect((await call("PUT", `skills/plugin/pdf${q}`, { doc: { ...doc, name: "pdf" } })).status).toBe(400);
  });
});

const echo = { name: "echo-args", description: "Print its arguments", command: `node -e "console.log('got', process.argv.slice(1).join(','))" {files}`, risk: "allow", argsHint: "file paths" };

describe("script tools", () => {
  it("saves, lists, test-runs and deletes a script tool", async () => {
    expect((await call("PUT", "tools/echo-args", { tool: echo, create: true })).status).toBe(200);
    expect((await call("PUT", "tools/echo-args", { tool: echo, create: true })).status).toBe(409);
    const list = await (await call("GET", `tools${q}`)).json();
    expect(list.scripts.map((t: any) => t.name)).toEqual(["echo-args"]);
    const run = await (await call("POST", `tools/test${q}`, { tool: echo, values: { files: "a.sql b.sql" } })).json();
    expect(run).toMatchObject({ exitCode: 0, argv: expect.arrayContaining(["a.sql", "b.sql"]) });
    expect(run.output).toContain("got a.sql,b.sql");
    expect((await call("POST", `tools/test${q}`, { tool: echo, values: { files: "x && whoami" } })).status).toBe(200);
    expect((await (await call("POST", `tools/test${q}`, { tool: echo, values: { files: "x && whoami" } })).json()).error).toMatch(/isn't allowed/);
    expect((await call("PUT", "tools/status", { tool: { ...echo, name: "status" }, create: true })).status).toBe(400);
  });

  it("gives built-in tools their level from Claude Code settings", async () => {
    fs.mkdirSync(path.join(project, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(claudeHome, "settings.json"), JSON.stringify({ permissions: { allow: ["WebFetch", "Bash(npm test:*)"] } }));
    fs.writeFileSync(path.join(project, ".claude", "settings.json"), JSON.stringify({ permissions: { deny: ["WebSearch"] } }));
    const { builtIn } = await (await call("GET", `tools${q}`)).json();
    const level = (n: string) => builtIn.find((t: any) => t.name === n).level;
    expect([level("Read"), level("Edit"), level("Bash"), level("WebFetch"), level("WebSearch")]).toEqual(["allowed", "asks", "asks", "allowed", "blocked"]);
  });

  it("lets the broker apply a script tool's risk", async () => {
    const permission = (tool: string, input: unknown) =>
      fetch(`${base}/hook/permission`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: "s-cat", cwd: project, hook_event_name: "PermissionRequest", tool_name: tool, tool_input: input }),
      });
    const id = "mcp__plugin_claude-office_office__echo-args";
    expect(await (await permission(id, { files: "a.sql" })).json()).toMatchObject({ hookSpecificOutput: { decision: { behavior: "allow" } } });
    await call("PUT", "tools/echo-args", { tool: { ...echo, risk: "deny" } });
    expect(await (await permission(id, { files: "a.sql" })).json()).toMatchObject({ hookSpecificOutput: { decision: { behavior: "deny" } } });
    await call("PUT", "tools/echo-args", { tool: { ...echo, risk: "ask" } });
    const held = permission(id, { files: "a.sql" });
    await new Promise((r) => setTimeout(r, 150));
    const { state } = await (await call("GET", "bootstrap")).json();
    const card = state.inbox.find((i: any) => i.toolName === id);
    expect(card.preview).toMatchObject({ format: "shell", title: expect.stringMatching(/^Run echo-args/) });
    expect(card.preview.body).toContain("a.sql");
    await call("POST", `inbox/${card.id}`, { action: "deny", message: "not now" });
    expect((await (await held).json()).hookSpecificOutput.decision.behavior).toBe("deny");
  });
});

describe("office MCP server", () => {
  it("lists script tools and runs them in the project folder", async () => {
    await call("PUT", "tools/echo-args", { tool: { ...echo, risk: "allow" } });
    const out = path.join(home, "mcp-test.mjs");
    await esbuild.build({ entryPoints: [path.resolve(__dirname, "../../mcp/src/index.ts")], bundle: true, platform: "node", format: "esm", target: "node20", outfile: out, logLevel: "silent" });
    const child = spawn(process.execPath, [out], { cwd: project, env: { ...process.env, CLAUDE_OFFICE_HOME: home, CLAUDE_PROJECT_DIR: project } });
    const replies = new Map<number, any>();
    let buf = "";
    child.stdout.on("data", (d) => {
      buf += d;
      for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
        const msg = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        if (msg.id != null) replies.set(msg.id, msg);
      }
    });
    const ask = async (id: number, method: string, params: unknown = {}) => {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      for (let i = 0; i < 200 && !replies.has(id); i++) await new Promise((r) => setTimeout(r, 25));
      return replies.get(id);
    };
    try {
      expect((await ask(1, "initialize", { protocolVersion: "2025-06-18" })).result.capabilities.tools.listChanged).toBe(true);
      const tools = (await ask(2, "tools/list")).result.tools;
      expect(tools.map((t: any) => t.name)).toEqual(["status", "ask_em", "echo-args"]);
      expect(tools[2].inputSchema).toMatchObject({ required: ["files"] });
      const res = (await ask(3, "tools/call", { name: "echo-args", arguments: { files: "x.sql" } })).result;
      expect(res.isError).toBeUndefined();
      expect(res.content[0].text).toMatch(/got x\.sql\nexit 0/);
    } finally {
      child.kill();
    }
  });
});
