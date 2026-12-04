// MCP servers for the Directory: read what Claude Code has configured, test a server (start it or call it
// and list its tools), add and remove servers through Claude Code's own CLI, and set per-tool permissions
// in Claude Code's settings (only entries the office added are ever changed).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { OFFICE_VERSION } from "@claude-office/shared";
import { CatalogError } from "./catalog.ts";
import { cleanEnv, listPlugins, type PluginEntry } from "./launcher.ts";
import { claudeDir, paths, pluginRoot } from "./paths.ts";
import { writeFileAtomic } from "./store.ts";

export type McpScope = "user" | "project" | "local" | "plugin";
export type ToolLevel = "allowed" | "asks" | "hidden";

export interface McpConfig {
  type?: "stdio" | "http" | "sse";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

export interface McpServerInfo {
  name: string;
  scope: McpScope;
  plugin?: string;
  transport: "stdio" | "http" | "sse";
  /** The command line or URL. */
  target: string;
  /** env and headers with secret values masked to their last 4 characters. */
  env: Array<{ key: string; value: string; secret: boolean }>;
  headers: Array<{ key: string; value: string; secret: boolean }>;
  /** Per-tool levels from Claude Code's settings, for tools that have an entry. */
  levels: Record<string, ToolLevel>;
}

export interface McpTool {
  name: string;
  description?: string;
  readOnly?: boolean;
}

export interface McpTestResult {
  status: "connected" | "needs-auth" | "error" | "unsupported";
  ms: number;
  tools?: McpTool[];
  error?: string;
}

export const MCP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SECRET_KEY = /token|secret|password|passwd|api[_-]?key|private|credential|auth|pat$|^pat|cookie|session/i;
export const isSecretKey = (key: string) => SECRET_KEY.test(key);
const mask = (v: string) => (/^\$\{[^}]+\}$/.test(v) ? v : `••••${v.slice(-4)}`);

/** Claude Code's global config (user and local MCP servers). */
export const claudeJsonPath = () => (process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, ".claude.json") : path.join(os.homedir(), ".claude.json"));

function readJson(file: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

const transportOf = (c: McpConfig): McpServerInfo["transport"] => (c.type === "http" || c.type === "sse" ? c.type : c.url ? "http" : "stdio");

/** The configs Claude Code would load, by scope. Values are real (unmasked); never send these to the browser as they are. */
export async function readMcpConfigs(project?: string, plugins: () => Promise<PluginEntry[]> = listPlugins): Promise<Array<{ name: string; scope: McpScope; plugin?: string; root?: string; config: McpConfig }>> {
  const out: Array<{ name: string; scope: McpScope; plugin?: string; root?: string; config: McpConfig }> = [];
  const add = (servers: unknown, scope: McpScope, plugin?: string, root?: string) => {
    if (!servers || typeof servers !== "object") return;
    for (const [name, config] of Object.entries(servers as Record<string, McpConfig>)) if (config && typeof config === "object") out.push({ name, scope, plugin, root, config });
  };
  const global = readJson(claudeJsonPath());
  add(global?.mcpServers, "user");
  if (project) {
    add(readJson(path.join(project, ".mcp.json"))?.mcpServers, "project");
    const projects = global?.projects ?? {};
    const key = Object.keys(projects).find((k) => path.resolve(k).toLowerCase() === path.resolve(project).toLowerCase());
    if (key) add(projects[key]?.mcpServers, "local");
  }
  const pluginRoots = new Map<string, string>([[pluginRoot, "claude-office"]]);
  for (const p of await plugins()) if (p.installPath && p.enabled !== false) pluginRoots.set(p.installPath, p.id.split("@")[0]);
  const seen = new Set<string>();
  for (const [root, id] of pluginRoots) {
    if (seen.has(path.resolve(root).toLowerCase())) continue;
    seen.add(path.resolve(root).toLowerCase());
    const file = readJson(path.join(root, ".mcp.json"));
    add(file?.mcpServers ?? file, "plugin", id, root);
  }
  return out;
}

export async function listMcpServers(project?: string, plugins?: () => Promise<PluginEntry[]>): Promise<McpServerInfo[]> {
  const configs = await readMcpConfigs(project, plugins);
  return configs.map(({ name, scope, plugin, config }) => {
    const pairs = (o: Record<string, string> | undefined) => Object.entries(o ?? {}).map(([key, value]) => ({ key, value: isSecretKey(key) ? mask(String(value)) : String(value), secret: isSecretKey(key) }));
    const transport = transportOf(config);
    return {
      name,
      scope,
      plugin,
      transport,
      target: transport === "stdio" ? [config.command, ...(config.args ?? [])].filter(Boolean).join(" ") : (config.url ?? ""),
      env: pairs(config.env),
      headers: pairs(config.headers),
      levels: scope === "plugin" ? {} : toolLevels(settingsFileFor(scope === "user" ? "user" : scope, project), name),
    };
  });
}

/** One real value, for "show" (it is hidden again after a few seconds). */
export async function secretValue(scope: McpScope, name: string, key: string, project?: string): Promise<string> {
  const found = (await readMcpConfigs(project, async () => [])).find((c) => c.scope === scope && c.name === name);
  const v = found?.config.env?.[key] ?? found?.config.headers?.[key];
  if (v === undefined) throw new CatalogError(404, `no ${key} on ${name}`);
  return v;
}

// ------------------------------------------------------------------ testing a server

/** ${VAR} and ${VAR:-default} from the environment, as Claude Code expands them; ${CLAUDE_PLUGIN_ROOT} for plugins. */
function expand(v: string, extra: Record<string, string> = {}): string {
  return v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_, k: string, d?: string) => extra[k] ?? process.env[k] ?? d ?? "");
}

export async function testMcpServer(config: McpConfig, opts: { cwd: string; timeoutMs?: number; pluginRoot?: string }): Promise<McpTestResult> {
  const started = Date.now();
  const extra: Record<string, string> = opts.pluginRoot ? { CLAUDE_PLUGIN_ROOT: opts.pluginRoot } : {};
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const done = (r: Omit<McpTestResult, "ms">): McpTestResult => ({ ...r, ms: Date.now() - started });
  try {
    const transport = transportOf(config);
    if (transport === "stdio") return done(await testStdio(config, extra, opts.cwd, timeoutMs));
    if (transport === "http") return done(await testHttp(config, extra, timeoutMs));
    return done(await testSse(config, extra, timeoutMs));
  } catch (e) {
    return done({ status: "error", error: (e as Error).message });
  }
}

const INIT = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-workspace", version: OFFICE_VERSION } };
const toolsOf = (list: any[]): McpTool[] => list.map((t) => ({ name: String(t.name), description: t.description ? String(t.description).split("\n")[0].slice(0, 160) : undefined, readOnly: t.annotations?.readOnlyHint === true }));
const cmdQuote = (a: string) => (/[\s,;=]/.test(a) || a === "" ? `"${a}"` : a);

function testStdio(config: McpConfig, extra: Record<string, string>, cwd: string, timeoutMs: number): Promise<Omit<McpTestResult, "ms">> {
  const command = expand(config.command ?? "", extra);
  const args = (config.args ?? []).map((a) => expand(String(a), extra));
  if (!command) return Promise.resolve({ status: "error", error: "no command to run" });
  const env = { ...cleanEnv(process.env), ...Object.fromEntries(Object.entries(config.env ?? {}).map(([k, v]) => [k, expand(String(v), extra)])) };

  const attempt = (cmd: string, argv: string[], fallback: boolean): Promise<Omit<McpTestResult, "ms">> =>
    new Promise((resolve) => {
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(cmd, argv, { cwd, env, shell: false, windowsHide: true, windowsVerbatimArguments: cmd === "cmd.exe" });
      } catch (e) {
        return resolve(retry(e as NodeJS.ErrnoException));
      }
      let stderr = "";
      let buf = "";
      let next = 1;
      const waiting = new Map<number, (msg: any) => void>();
      const finish = (r: Omit<McpTestResult, "ms">) => {
        clearTimeout(timer);
        child.kill();
        resolve(r);
      };
      const timer = setTimeout(() => finish({ status: "error", error: `no answer in ${Math.round(timeoutMs / 1000)} s${stderr ? `: ${stderr.trim().slice(-300)}` : ""}` }), timeoutMs);
      const send = (method: string, params: unknown, notify = false) => {
        const id = notify ? undefined : next++;
        child.stdin?.write(JSON.stringify({ jsonrpc: "2.0", ...(id ? { id } : {}), method, params }) + "\n");
        return id ? new Promise<any>((r) => waiting.set(id, r)) : Promise.resolve(null);
      };
      child.stdout?.on("data", (d: Buffer) => {
        buf += d.toString("utf8");
        for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line.startsWith("{")) continue;
          try {
            const msg = JSON.parse(line);
            if (msg.id != null && waiting.has(msg.id)) waiting.get(msg.id)!(msg);
          } catch {
            // Not JSON-RPC (a log line): ignore.
          }
        }
      });
      child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString("utf8")).slice(-4000)));
      child.on("error", (e: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        resolve(retry(e));
      });
      child.on("exit", (code) => finish({ status: "error", error: `the server stopped (exit ${code})${stderr ? `: ${stderr.trim().slice(-300)}` : ""}` }));
      (async () => {
        const init = await send("initialize", INIT);
        if (init.error) return finish({ status: "error", error: init.error.message ?? "initialize failed" });
        await send("notifications/initialized", {}, true);
        const tools: any[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < 20; page++) {
          const res = await send("tools/list", cursor ? { cursor } : {});
          if (res.error) return finish({ status: "error", error: res.error.message ?? "tools/list failed" });
          tools.push(...(res.result?.tools ?? []));
          cursor = res.result?.nextCursor;
          if (!cursor) break;
        }
        finish({ status: "connected", tools: toolsOf(tools) });
      })().catch((e) => finish({ status: "error", error: (e as Error).message }));

      function retry(e: NodeJS.ErrnoException): Omit<McpTestResult, "ms"> | Promise<Omit<McpTestResult, "ms">> {
        // npx and other .cmd shims only start through cmd.exe on Windows.
        if (fallback && process.platform === "win32" && (e.code === "ENOENT" || e.code === "EINVAL")) return attempt("cmd.exe", ["/d", "/s", "/c", `"${[command, ...args].map(cmdQuote).join(" ")}"`], false);
        return { status: "error", error: `couldn't start ${command}: ${e.code ?? e.message}` };
      }
    });
  return attempt(command, args, true);
}

async function rpcHttp(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<{ res: Response; msg: any }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !(body as any).id) return { res, msg: null };
  if (type.includes("text/event-stream")) {
    const text = await res.text();
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      try {
        const msg = JSON.parse(line.slice(5).trim());
        if (msg.id === (body as any).id) return { res, msg };
      } catch {
        // keep reading
      }
    }
    return { res, msg: null };
  }
  return { res, msg: await res.json().catch(() => null) };
}

async function testHttp(config: McpConfig, extra: Record<string, string>, timeoutMs: number): Promise<Omit<McpTestResult, "ms">> {
  const url = expand(config.url ?? "", extra);
  if (!/^https?:\/\//.test(url)) return { status: "error", error: "the URL must start with http:// or https://" };
  const headers = Object.fromEntries(Object.entries(config.headers ?? {}).map(([k, v]) => [k, expand(String(v), extra)]));
  const init = await rpcHttp(url, headers, { jsonrpc: "2.0", id: 1, method: "initialize", params: INIT }, timeoutMs);
  if (init.res.status === 401 || init.res.status === 403) return { status: "needs-auth", error: "the server wants you to sign in" };
  if (!init.res.ok) return { status: "error", error: `HTTP ${init.res.status} ${init.res.statusText}` };
  if (!init.msg || init.msg.error) return { status: "error", error: init.msg?.error?.message ?? "no initialize answer" };
  const session = init.res.headers.get("mcp-session-id");
  const h = { ...headers, ...(session ? { "mcp-session-id": session } : {}) };
  await rpcHttp(url, h, { jsonrpc: "2.0", method: "notifications/initialized" }, timeoutMs).catch(() => {});
  const tools: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const r = await rpcHttp(url, h, { jsonrpc: "2.0", id: 2 + page, method: "tools/list", params: cursor ? { cursor } : {} }, timeoutMs);
    if (!r.msg || r.msg.error) return { status: "error", error: r.msg?.error?.message ?? `tools/list: HTTP ${r.res.status}` };
    tools.push(...(r.msg.result?.tools ?? []));
    cursor = r.msg.result?.nextCursor;
    if (!cursor) break;
  }
  return { status: "connected", tools: toolsOf(tools) };
}

async function testSse(config: McpConfig, extra: Record<string, string>, timeoutMs: number): Promise<Omit<McpTestResult, "ms">> {
  const url = expand(config.url ?? "", extra);
  const headers = Object.fromEntries(Object.entries(config.headers ?? {}).map(([k, v]) => [k, expand(String(v), extra)]));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(timeoutMs, 10_000));
  try {
    const res = await fetch(url, { headers: { accept: "text/event-stream", ...headers }, signal: ctrl.signal });
    if (res.status === 401 || res.status === 403) return { status: "needs-auth", error: "the server wants you to sign in" };
    if (!res.ok) return { status: "error", error: `HTTP ${res.status} ${res.statusText}` };
    return { status: "unsupported", error: "the server answers; check its tools with /mcp in Claude Code (older SSE servers can't be listed here)" };
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

// ------------------------------------------------------------------ add and remove through Claude Code's CLI

export interface ClaudeCliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}
export type ClaudeCli = (args: string[], opts: { cwd: string; input?: string }) => Promise<ClaudeCliResult>;

/** Run `claude …` (the JSON config goes through stdin, so secrets never appear in a process list). */
export const runClaudeCli: ClaudeCli = (args, opts) => {
  const run = (cmd: string, argv: string[], fallback: boolean): Promise<ClaudeCliResult> =>
    new Promise((resolve) => {
      const child = spawn(cmd, argv, { cwd: opts.cwd, env: cleanEnv(process.env), shell: false, windowsHide: true, windowsVerbatimArguments: cmd === "cmd.exe" });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => child.kill(), 60_000);
      child.stdout?.on("data", (d) => (stdout += d));
      child.stderr?.on("data", (d) => (stderr += d));
      child.on("error", (e: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        if (fallback && process.platform === "win32" && e.code === "ENOENT") return resolve(run("cmd.exe", ["/d", "/s", "/c", `"claude ${argv.join(" ")}"`], false));
        resolve({ code: null, stdout, stderr: `couldn't run claude: ${e.code ?? e.message}` });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
      if (opts.input !== undefined) child.stdin?.end(opts.input);
      else child.stdin?.end();
    });
  return run("claude", args, true);
};

/** Add (or replace) a server. For project scope, secret values are written as ${KEY} references. */
export async function saveMcpServer(
  cli: ClaudeCli,
  input: { name: string; scope: "user" | "project"; config: McpConfig; secretKeys?: string[]; replace?: boolean },
  project?: string,
): Promise<{ references: string[] }> {
  if (!MCP_NAME_RE.test(input.name)) throw new CatalogError(400, "Name: letters, digits, dashes and underscores");
  if (input.scope === "project" && !project) throw new CatalogError(400, "open a floor first: project servers are saved in its .mcp.json");
  const c = input.config;
  const transport = transportOf(c);
  const references: string[] = [];
  const withRefs = (o: Record<string, string> | undefined) => {
    if (!o) return undefined;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(o)) {
      const secret = (input.secretKeys ?? []).includes(k) || isSecretKey(k);
      if (input.scope === "project" && secret && !/^\$\{[^}]+\}$/.test(v)) {
        const ref = k.replace(/[^A-Za-z0-9_]/g, "_").toUpperCase();
        out[k] = k.toLowerCase() === "authorization" ? `Bearer \${${input.name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_TOKEN}` : `\${${ref}}`;
        references.push(out[k].replace(/^Bearer /, ""));
      } else out[k] = v;
    }
    return Object.keys(out).length ? out : undefined;
  };
  const json =
    transport === "stdio"
      ? { type: "stdio", command: c.command, args: c.args ?? [], ...(c.env && Object.keys(c.env).length ? { env: withRefs(c.env) } : {}) }
      : { type: transport, url: c.url, ...(c.headers && Object.keys(c.headers).length ? { headers: withRefs(c.headers) } : {}) };
  if (transport === "stdio" && !c.command) throw new CatalogError(400, "a local server needs a command");
  if (transport !== "stdio" && !/^https?:\/\//.test(c.url ?? "")) throw new CatalogError(400, "a remote server needs an http(s) URL");
  const cwd = project ?? os.homedir();
  if (input.replace) await cli(["mcp", "remove", input.name, "--scope", input.scope], { cwd });
  const res = await cli(["mcp", "add-json", input.name, "-", "--scope", input.scope], { cwd, input: JSON.stringify(json) });
  if (res.code !== 0) throw new CatalogError(500, `claude mcp add-json failed: ${(res.stderr || res.stdout).trim().slice(0, 300) || `exit ${res.code}`}`);
  return { references };
}

export async function removeMcpServer(cli: ClaudeCli, name: string, scope: "user" | "project" | "local", project?: string) {
  if (!MCP_NAME_RE.test(name)) throw new CatalogError(400, "bad server name");
  const res = await cli(["mcp", "remove", name, "--scope", scope], { cwd: project ?? os.homedir() });
  if (res.code !== 0) throw new CatalogError(500, `claude mcp remove failed: ${(res.stderr || res.stdout).trim().slice(0, 300) || `exit ${res.code}`}`);
  const file = settingsFileFor(scope, project);
  if (file) setToolLevels(file, name, {}, true);
}

// ------------------------------------------------------------------ per-tool permissions in Claude Code settings

export function settingsFileFor(scope: "user" | "project" | "local", project?: string): string {
  if (scope === "user") return path.join(claudeDir, "settings.json");
  if (!project) throw new CatalogError(400, "open a floor first");
  return path.join(project, ".claude", scope === "local" ? "settings.local.json" : "settings.json");
}

const trackFile = () => paths.permissions;
type Tracked = Record<string, string[]>; // settings file -> "allow:mcp__x__y" / "deny:…" entries the office added

const toolId = (server: string, tool: string) => `mcp__${server}__${tool}`;

/** Levels for a server's tools that have an exact allow / ask / deny entry. */
export function toolLevels(file: string, server: string): Record<string, ToolLevel> {
  const p = readJson(file)?.permissions ?? {};
  const out: Record<string, ToolLevel> = {};
  const prefix = `mcp__${server}__`;
  for (const [list, level] of [["allow", "allowed"], ["ask", "asks"], ["deny", "hidden"]] as const)
    for (const e of Array.isArray(p[list]) ? p[list] : []) if (typeof e === "string" && e.startsWith(prefix)) out[e.slice(prefix.length)] = level;
  return out;
}

/**
 * Set tool levels: allowed → an allow entry, hidden → a deny entry, asks → no entry (Claude Code asks by
 * default). Entries the EM wrote by hand are left alone. `clearAll` removes every entry the office added
 * for the server.
 */
export function setToolLevels(file: string, server: string, levels: Record<string, ToolLevel>, clearAll = false) {
  const tracked: Tracked = readJson(trackFile()) ?? {};
  const mine = new Set(tracked[file] ?? []);
  const settings = readJson(file) ?? {};
  const perms = (settings.permissions ??= {});
  const lists = { allow: (perms.allow ??= []) as string[], ask: (perms.ask ??= []) as string[], deny: (perms.deny ??= []) as string[] };
  const drop = (list: keyof typeof lists, entry: string) => {
    if (!mine.has(`${list}:${entry}`)) return;
    lists[list].splice(0, lists[list].length, ...lists[list].filter((e) => e !== entry));
    mine.delete(`${list}:${entry}`);
  };
  const tools = clearAll ? [...mine].filter((m) => m.split(":")[1]?.startsWith(`mcp__${server}__`)).map((m) => m.split(":")[1].slice(`mcp__${server}__`.length)) : Object.keys(levels);
  for (const tool of new Set(tools)) {
    const entry = toolId(server, tool);
    for (const list of ["allow", "ask", "deny"] as const) drop(list, entry);
    if (clearAll) continue;
    const target = levels[tool] === "allowed" ? "allow" : levels[tool] === "hidden" ? "deny" : null;
    if (target && !lists[target].includes(entry)) {
      lists[target].push(entry);
      mine.add(`${target}:${entry}`);
    }
  }
  for (const k of ["allow", "ask", "deny"] as const) if (!lists[k].length) delete perms[k];
  if (!Object.keys(perms).length) delete settings.permissions;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(settings, null, 2) + "\n");
  tracked[file] = [...mine];
  writeFileAtomic(trackFile(), JSON.stringify(tracked, null, 2));
}
