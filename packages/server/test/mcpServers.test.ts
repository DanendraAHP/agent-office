// MCP servers over HTTP: list, test (stdio and HTTP), add/remove through a fake `claude mcp` CLI, secrets
// as ${VAR} references in project scope, masked values, and per-tool permissions the office tracks.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const home = tmp("office-mcp-home-");
const claudeHome = tmp("office-mcp-claude-");
const project = tmp("office-mcp-project-");
process.env.CLAUDE_OFFICE_HOME = home;
process.env.CLAUDE_CONFIG_DIR = claudeHome;
process.env.CLAUDE_OFFICE_PLUGIN_ROOT = path.resolve(__dirname, "../../../plugins/claude-office");
process.env.CLAUDE_OFFICE_BUILTIN_ROSTER = path.resolve(__dirname, "../../../roster");

// A tiny stdio MCP server with one read-only and one writing tool.
const serverScript = path.join(project, "echo-mcp.js");
fs.writeFileSync(
  serverScript,
  `const rl = require("readline").createInterface({ input: process.stdin });
rl.on("line", (l) => {
  const m = JSON.parse(l);
  if (m.method === "initialize") out({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "echo", version: "1" } });
  if (m.method === "tools/list") out({ tools: [
    { name: "read_thing", description: "Reads a thing\\nmore", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
    { name: "write_thing", description: "Writes a thing (" + (process.env.ORG || "no org") + ")", inputSchema: { type: "object" } },
  ] });
  function out(result) { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }) + "\\n"); }
});`,
);

// A fake \`claude mcp\` that writes the files Claude Code would.
const calls: Array<{ args: string[]; input?: string; cwd: string }> = [];
const fakeCli = async (args: string[], opts: { cwd: string; input?: string }) => {
  calls.push({ args, input: opts.input, cwd: opts.cwd });
  const [, cmd, name] = args;
  const scope = args[args.indexOf("--scope") + 1];
  const file = scope === "project" ? path.join(opts.cwd, ".mcp.json") : path.join(claudeHome, ".claude.json");
  const json = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  json.mcpServers ??= {};
  if (cmd === "add-json") json.mcpServers[name] = JSON.parse(opts.input!);
  if (cmd === "remove") delete json.mcpServers[name];
  fs.writeFileSync(file, JSON.stringify(json, null, 2));
  return { code: 0, stdout: "", stderr: "" };
};

const { createOfficeServer } = await import("../src/server.ts");
const PORT = 47700 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${PORT}`;
const office = createOfficeServer({ port: PORT, log: () => {}, claudeCli: fakeCli, launchDeps: { plugins: async () => [] } });
const auth = { "x-office-token": office.token, "content-type": "application/json" };
const q = `?project=${encodeURIComponent(project)}`;
const call = (method: string, route: string, body?: unknown) => fetch(`${base}/api/${route}`, { method, headers: auth, body: body === undefined ? undefined : JSON.stringify(body) });

// Remote servers: one answers, one wants a sign-in.
const remote = http.createServer((req, res) => {
  if (req.url === "/locked") return res.writeHead(401, { "www-authenticate": "Bearer" }).end();
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const m = JSON.parse(body);
    if (!m.id) return res.writeHead(202).end();
    const result = m.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "remote", version: "1" } } : { tools: [{ name: "search_issues", description: "Find issues" }] };
    res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": "s1" }).end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result })}\n\n`);
  });
});

beforeAll(async () => {
  await office.listen();
  await new Promise<void>((r) => remote.listen(0, "127.0.0.1", r));
});
afterAll(async () => {
  await office.close();
  remote.close();
  for (const d of [home, claudeHome, project]) fs.rmSync(d, { recursive: true, force: true });
});

const stdio = { type: "stdio" as const, command: process.execPath, args: [serverScript], env: { ORG: "pfm", API_TOKEN: "secret-1234" } };

describe("testing a server", () => {
  it("starts a local server and lists its tools", async () => {
    const r = await (await call("POST", `mcp/test${q}`, { config: stdio })).json();
    expect(r.status).toBe("connected");
    expect(r.tools).toEqual([
      { name: "read_thing", description: "Reads a thing", readOnly: true },
      { name: "write_thing", description: "Writes a thing (pfm)", readOnly: false },
    ]);
  });

  it("calls a remote server, and says when it wants a sign-in", async () => {
    const port = (remote.address() as any).port;
    const ok = await (await call("POST", `mcp/test${q}`, { config: { type: "http", url: `http://127.0.0.1:${port}/mcp` } })).json();
    expect(ok).toMatchObject({ status: "connected", tools: [{ name: "search_issues" }] });
    const locked = await (await call("POST", `mcp/test${q}`, { config: { type: "http", url: `http://127.0.0.1:${port}/locked` } })).json();
    expect(locked.status).toBe("needs-auth");
  });

  it("reports a server that won't start", async () => {
    const r = await (await call("POST", `mcp/test${q}`, { config: { command: "definitely-not-a-program-xyz" } })).json();
    expect(r.status).toBe("error");
  });
});

describe("adding servers", () => {
  it("writes project servers with secrets as ${VAR} references, through stdin", async () => {
    const res = await (await call("PUT", `mcp/project/echo${q}`, { config: stdio, levels: { read_thing: "allowed", write_thing: "hidden" } })).json();
    expect(res.references).toEqual(["${API_TOKEN}"]);
    const add = calls.find((c) => c.args[1] === "add-json")!;
    expect(add.args).toEqual(["mcp", "add-json", "echo", "-", "--scope", "project"]);
    expect(add.args.join(" ")).not.toContain("secret-1234");
    const mcpJson = JSON.parse(fs.readFileSync(path.join(project, ".mcp.json"), "utf8"));
    expect(mcpJson.mcpServers.echo.env).toEqual({ ORG: "pfm", API_TOKEN: "${API_TOKEN}" });
    const settings = JSON.parse(fs.readFileSync(path.join(project, ".claude", "settings.json"), "utf8"));
    expect(settings.permissions).toEqual({ allow: ["mcp__echo__read_thing"], deny: ["mcp__echo__write_thing"] });
  });

  it("lists servers with masked secrets and their tool levels", async () => {
    await call("PUT", "mcp/user/vault", { config: { ...stdio, env: { VAULT_TOKEN: "hvs.abcd9876" } } });
    const { servers } = await (await call("GET", `mcp${q}`)).json();
    const echo = servers.find((s: any) => s.name === "echo");
    expect(echo).toMatchObject({ scope: "project", transport: "stdio", levels: { read_thing: "allowed", write_thing: "hidden" } });
    expect(echo.env).toContainEqual({ key: "API_TOKEN", value: "${API_TOKEN}", secret: true });
    const vault = servers.find((s: any) => s.name === "vault");
    expect(vault.env).toEqual([{ key: "VAULT_TOKEN", value: "••••9876", secret: true }]);
    expect(servers.some((s: any) => s.scope === "plugin" && s.name === "office")).toBe(true);
    expect((await (await call("GET", "mcp/user/vault/secret?key=VAULT_TOKEN")).json()).value).toBe("hvs.abcd9876");
  });

  it("keeps a secret the EM didn't retype when the server is edited", async () => {
    await call("PUT", "mcp/user/vault", { config: { ...stdio, env: { VAULT_TOKEN: "••••9876", ORG: "x" } }, previous: { scope: "user", name: "vault" } });
    const saved = JSON.parse(fs.readFileSync(path.join(claudeHome, ".claude.json"), "utf8")).mcpServers.vault;
    expect(saved.env).toEqual({ VAULT_TOKEN: "hvs.abcd9876", ORG: "x" });
  });
});

describe("tool permissions", () => {
  it("changes only the entries the office added", async () => {
    const file = path.join(project, ".claude", "settings.json");
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    s.permissions.allow.push("mcp__echo__mine_by_hand");
    s.permissions.deny.push("Bash(rm -rf:*)");
    fs.writeFileSync(file, JSON.stringify(s));
    await call("PUT", `mcp/project/echo/levels${q}`, { levels: { read_thing: "asks", write_thing: "allowed" } });
    let p = JSON.parse(fs.readFileSync(file, "utf8")).permissions;
    expect(p.allow.sort()).toEqual(["mcp__echo__mine_by_hand", "mcp__echo__write_thing"]);
    expect(p.deny).toEqual(["Bash(rm -rf:*)"]);
    await call("DELETE", `mcp/project/echo${q}`);
    p = JSON.parse(fs.readFileSync(file, "utf8")).permissions;
    expect(p).toEqual({ allow: ["mcp__echo__mine_by_hand"], deny: ["Bash(rm -rf:*)"] });
    expect(JSON.parse(fs.readFileSync(path.join(project, ".mcp.json"), "utf8")).mcpServers.echo).toBeUndefined();
  });
});
