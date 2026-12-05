// The office server: receives Claude Code hooks, keeps the office state, brokers approvals,
// and serves the 3D web UI over HTTP + WebSocket on 127.0.0.1 only.
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import {
  applyEvent,
  compileAgent,
  normalizeHook,
  officeToolName,
  OFFICE_VERSION,
  parseTemplate,
  resolveRoster,
  THEMES,
  validateScriptTool,
  type AgentTemplate,
  type ScriptTool,
  type SkillDoc,
  type Layout,
  type OfficeEvent,
  type OfficeState,
} from "@claude-office/shared";
import { Broker, type Decision } from "./broker.ts";
import { runScriptTool } from "@claude-office/shared/runScript";
import { attachSkillFile, CatalogError, deleteScriptTool, deleteSkill, listSkills, loadScriptTools, permissionLevels, projectDir, saveScriptTool, saveSkill, scriptCwd, type WritableScope } from "./catalog.ts";
import { draftWithClaude, type BuilderRequest, type ClaudeRunner } from "./builder.ts";
import { listMcpServers, readMcpConfigs, removeMcpServer, runClaudeCli, saveMcpServer, secretValue, setToolLevels, settingsFileFor, testMcpServer, type ClaudeCli, type McpConfig, type ToolLevel } from "./mcpServers.ts";
import { agentFlagFor, cleanEnv, detectTerminal, isPluginInstalled, isSessionId, launchFloor, pickFile, pickFolder, validateLaunch, type LaunchDeps, type LaunchRequest } from "./launcher.ts";
import { paths } from "./paths.ts";
import {
  deleteLayout,
  deleteUserTemplate,
  getOrCreateToken,
  initDataDir,
  loadLayouts,
  loadRoster,
  loadSettings,
  loadState,
  MAX_APPROVAL_TIMEOUT_SEC,
  saveLayout,
  saveSettings,
  saveStateSoon,
  saveUserTemplate,
  validateLayout,
  type RosterSnapshot,
  type Settings,
} from "./store.ts";
import { agentsDirFor, exportRosterPlugin, syncAgents } from "./sync.ts";

/** Replace masked values ("••••3f2a") that the EM didn't retype with the real ones from the saved config. */
function keepSecrets(config: McpConfig, saved?: McpConfig): McpConfig {
  const fix = (o: Record<string, string> | undefined, old: Record<string, string> | undefined) =>
    o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "string" && v.startsWith("••••") && old?.[k] !== undefined ? old[k] : v])) : o;
  return { ...config, env: fix(config.env, saved?.env), headers: fix(config.headers, saved?.headers) };
}

/** Claude Code's built-in tools, as the Directory lists them. */
const BUILT_IN_TOOLS = ["Read", "Grep", "Glob", "Edit", "Write", "NotebookEdit", "Bash", "PowerShell", "WebFetch", "WebSearch", "Skill", "Agent", "AskUserQuestion", "SendMessage", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet"];

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const MAX_BODY = 4 * 1024 * 1024;
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface OfficeServerOptions {
  port: number;
  host?: string;
  /** Called after /api/shutdown has answered. */
  onShutdown?: () => void;
  log?: (msg: string) => void;
  /** Replaces how terminals are opened (used by tests). */
  launchDeps?: LaunchDeps;
  /** How often to check that launched terminals are still open (ms). */
  livenessMs?: number;
  /** Runs `claude mcp …` (replaced in tests). */
  claudeCli?: ClaudeCli;
  /** Runs `claude -p` for the builder helpers (replaced in tests). */
  claudeRunner?: ClaudeRunner;
}

export function createOfficeServer(opts: OfficeServerOptions) {
  initDataDir();
  const log = opts.log ?? ((m: string) => console.log(`[office] ${m}`));
  const token = getOrCreateToken();
  let settings: Settings = loadSettings();
  let roster: RosterSnapshot = loadRoster();
  let layouts: Layout[] = loadLayouts();
  const state: OfficeState = loadState();
  const clients = new Set<WebSocket>();
  /** PreToolUse calls of ask_em, so a question from the MCP server can be tied to the agent that asked. */
  const askHints: Array<{ sessionId: string; agentId: string | null; question: string; ts: number }> = [];

  let pickingFolder = false;
  const reviewerRoles = () => new Set(Object.values(roster.resolved).filter((r) => r.kind === "reviewer").map((r) => r.id));
  let reviewers = reviewerRoles();

  // ---------------------------------------------------------------- state + broadcast
  let flushTimer: NodeJS.Timeout | null = null;
  const send = (ws: WebSocket, msg: unknown) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };
  const broadcast = (msg: unknown) => {
    const data = JSON.stringify(msg);
    for (const ws of clients) if (ws.readyState === ws.OPEN) ws.send(data);
  };
  const scheduleStateBroadcast = () => {
    saveStateSoon(state);
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      broadcast({ type: "state", state });
    }, 60);
  };
  const emit = (ev: OfficeEvent) => {
    applyEvent(state, ev, { reviewerRoles: reviewers });
    scheduleStateBroadcast();
  };
  const rosterMessage = () => ({ type: "roster", ...roster });
  const layoutsMessage = () => ({ type: "layouts", layouts, activeLayoutId: settings.activeLayoutId });
  const settingsMessage = () => ({ type: "settings", settings });
  const reloadRoster = () => {
    roster = loadRoster();
    reviewers = reviewerRoles();
    broadcast(rosterMessage());
  };

  /** Session ids of the builder's own `claude -p` runs. */
  const builderSessions = new Set<string>();
  const broker = new Broker({ emit, timeoutSec: () => settings.approvalTimeoutSec, emAway: () => settings.emAway, scriptTool: (name) => loadScriptTools().find((t) => t.name === name) });

  // ---------------------------------------------------------------- helpers
  const readBody = (req: http.IncomingMessage): Promise<string> =>
    new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY) {
          reject(new HttpError(413, "body too large"));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  const readJson = async <T = any>(req: http.IncomingMessage): Promise<T> => {
    const text = await readBody(req);
    if (!text) return {} as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new HttpError(400, "invalid JSON");
    }
  };
  const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const hostOk = (req: http.IncomingMessage) => {
    const host = String(req.headers.host ?? "");
    const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
    return LOOPBACK_HOSTS.has(name);
  };
  const tokenOf = (req: http.IncomingMessage, url: URL) => String(req.headers["x-office-token"] ?? url.searchParams.get("t") ?? "");
  const authed = (req: http.IncomingMessage, url: URL) => {
    const t = tokenOf(req, url);
    return t.length === token.length && safeEqual(t, token);
  };
  /** Hook and MCP endpoints are called by local processes, never by a browser page. */
  const assertLocalCaller = (req: http.IncomingMessage) => {
    if (req.headers.origin) throw new HttpError(403, "browser requests are not allowed here");
    if (!String(req.headers["content-type"] ?? "").includes("application/json")) throw new HttpError(415, "expected application/json");
  };

  // ---------------------------------------------------------------- hooks
  async function handleHookEvent(req: http.IncomingMessage, res: http.ServerResponse) {
    assertLocalCaller(req);
    const raw = await readJson(req);
    // The builder's own drafting runs are not floors (their hooks are off; this catches any that slip through).
    if (builderSessions.has(String(raw.session_id))) return void res.writeHead(204).end();
    const ev = normalizeHook(raw);
    if (ev) {
      if (ev.kind === "tool_start" && officeToolName(ev.tool) === "ask_em") {
        const q = String((ev.input as any)?.question ?? "");
        askHints.push({ sessionId: ev.sessionId, agentId: ev.agentId, question: q, ts: Date.now() });
        if (askHints.length > 50) askHints.shift();
      }
      emit(ev);
    }
    res.writeHead(204);
    res.end();
  }

  async function handleHookPermission(req: http.IncomingMessage, res: http.ServerResponse) {
    assertLocalCaller(req);
    const raw = await readJson(req);
    if (builderSessions.has(String(raw.session_id))) return void res.writeHead(204).end();
    // Make sure the floor and agent exist even if the office started in the middle of a session.
    const sessionId = String(raw.session_id ?? "unknown");
    const agentId = typeof raw.agent_id === "string" ? raw.agent_id : null;
    if (!state.agents[`${sessionId}:${agentId ?? "main"}`]) {
      emit({ kind: "tool_start", ts: Date.now(), sessionId, cwd: raw.cwd, agentId, agentType: raw.agent_type ?? null, tool: String(raw.tool_name ?? "unknown"), toolUseId: null, input: raw.tool_input });
    }
    const { id, reply } = broker.permission(raw);
    if (id) res.on("close", () => !res.writableEnded && broker.abort(id));
    const out = await reply;
    if (res.destroyed) return;
    if (out) json(res, 200, out);
    else {
      res.writeHead(204);
      res.end();
    }
  }

  async function handleMcpAsk(req: http.IncomingMessage, res: http.ServerResponse) {
    assertLocalCaller(req);
    const body = await readJson<{ question?: string; options?: unknown[] }>(req);
    const question = String(body.question ?? "").trim();
    if (!question) throw new HttpError(400, "question is required");
    const options = (Array.isArray(body.options) ? body.options : []).map(String).filter(Boolean).slice(0, 6);
    const now = Date.now();
    const hintIndex = findLastIndex(askHints, (h) => h.question === question && now - h.ts < 60_000);
    const hint = hintIndex >= 0 ? askHints.splice(hintIndex, 1)[0] : undefined;
    const latestFloor = Object.values(state.floors).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const sessionId = hint?.sessionId ?? latestFloor?.sessionId ?? "unknown";
    const { id, reply } = broker.question({ sessionId, agentId: hint?.agentId ?? null, question, options });
    res.on("close", () => !res.writableEnded && broker.abort(id));
    const out = await reply;
    if (res.destroyed) return;
    json(res, 200, out ?? { answer: null, timeout: true });
  }

  // ---------------------------------------------------------------- API
  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
    if (!authed(req, url)) throw new HttpError(401, "missing or wrong office token; open the office with `claude-office open`");
    const parts = url.pathname.split("/").filter(Boolean).slice(1); // drop "api"
    const method = req.method ?? "GET";
    const [head, id, sub] = parts;

    if (head === "bootstrap" && method === "GET") {
      return json(res, 200, { version: OFFICE_VERSION, state, ...rosterMessage(), ...layoutsMessage(), settings });
    }
    if (head === "inbox" && id && method === "POST") {
      const body = await readJson<{ action: string; message?: string; answer?: string; note?: string }>(req);
      let ok = false;
      if (body.action === "pass") ok = broker.pass(id);
      else if (body.action === "allow" || body.action === "allow_always") ok = broker.decide(id, { action: body.action });
      else if (body.action === "deny") ok = broker.decide(id, { action: "deny", message: body.message });
      else if (body.action === "answer" && body.answer) ok = broker.decide(id, { action: "answer", answer: String(body.answer), note: body.note } as Decision);
      else throw new HttpError(400, "unknown action");
      return json(res, ok ? 200 : 410, { ok });
    }
    if (head === "settings" && method === "PUT") {
      const body = await readJson<Partial<Settings>>(req);
      if (typeof body.emAway === "boolean") {
        settings.emAway = body.emAway;
        if (body.emAway) broker.passAll();
      }
      if (body.approvalTimeoutSec != null) settings.approvalTimeoutSec = Math.min(MAX_APPROVAL_TIMEOUT_SEC, Math.max(10, Number(body.approvalTimeoutSec) || 60));
      if (typeof body.activeLayoutId === "string" && layouts.some((l) => l.id === body.activeLayoutId)) settings.activeLayoutId = body.activeLayoutId;
      if (body.theme !== undefined) {
        if (!THEMES.includes(body.theme)) throw new HttpError(400, `unknown theme; use one of ${THEMES.join(", ")}`);
        settings.theme = body.theme;
      }
      if (typeof body.themedNames === "boolean") settings.themedNames = body.themedNames;
      if (typeof body.ambient === "boolean") settings.ambient = body.ambient;
      saveSettings(settings);
      broadcast(settingsMessage());
      broadcast(layoutsMessage());
      return json(res, 200, settings);
    }
    if (head === "launcher" && method === "GET") {
      const [terminal, pluginInstalled] = await Promise.all([(opts.launchDeps?.terminal ?? detectTerminal)(), (opts.launchDeps?.pluginInstalled ?? isPluginInstalled)()]);
      return json(res, 200, { terminal: terminal.label, available: terminal.id !== "none", pluginInstalled, platform: process.platform });
    }
    if (head === "pick-folder" && method === "POST") {
      if (pickingFolder) throw new HttpError(409, "a folder picker is already open");
      pickingFolder = true;
      try {
        return json(res, 200, { path: await pickFolder() });
      } finally {
        pickingFolder = false;
      }
    }
    if (head === "pick-file" && method === "POST") {
      if (pickingFolder) throw new HttpError(409, "a file picker is already open");
      pickingFolder = true;
      try {
        const body = await readJson<{ title?: string }>(req);
        return json(res, 200, { path: await pickFile(body.title ?? "Choose a file") });
      } finally {
        pickingFolder = false;
      }
    }
    if (head === "builder" && id === "draft" && method === "POST") {
      const body = await readJson<BuilderRequest>(req);
      // Closing the request (the EM pressed Stop) stops the run.
      const ctrl = new AbortController();
      res.on("close", () => !res.writableEnded && ctrl.abort());
      try {
        const result = await draftWithClaude(body, {
          run: opts.claudeRunner,
          signal: ctrl.signal,
          onSession: (sid) => {
            builderSessions.add(sid);
            setTimeout(() => builderSessions.delete(sid), 10 * 60_000).unref();
          },
        });
        return json(res, 200, result);
      } catch (e) {
        if (e instanceof CatalogError) throw new HttpError(e.status, e.message);
        throw e;
      }
    }
    if (head === "skills" || head === "tools" || head === "mcp") {
      try {
        return await catalogRoute(head, id, sub, method, url, req, res);
      } catch (e) {
        if (e instanceof CatalogError) throw new HttpError(e.status, e.message);
        throw e;
      }
    }
    if (head === "floors" && id === "launch" && method === "POST") {
      const body = await readJson<LaunchRequest>(req);
      const err = validateLaunch(body);
      if (err) throw new HttpError(400, err);
      const cwd = path.resolve(body.cwd);
      const name = (body.name?.trim() || path.basename(cwd) || "floor").slice(0, 60);
      let agentFlag: string | null;
      try {
        agentFlag = agentFlagFor(body.agent === undefined ? "tech-lead" : body.agent, {
          builtInIds: roster.builtInIds,
          userIds: roster.templates.filter((t) => !t.builtIn).map((t) => t.id),
          cwd,
        });
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      const result = await launchFloor({ ...body, cwd, name, agentFlag, title: name }, {}, opts.launchDeps).catch((e: Error) => {
        throw new HttpError(500, `could not open a terminal: ${e.message}`);
      });
      emit({ kind: "floor_launch", ts: Date.now(), sessionId: result.sessionId, cwd, name, agent: agentFlag, terminal: result.terminal.label, task: body.prompt?.trim() || undefined });
      settings.recentFolders = [cwd, ...settings.recentFolders.filter((x) => x !== cwd)].slice(0, 10);
      saveSettings(settings);
      broadcast(settingsMessage());
      log(`launched floor "${name}" in ${result.terminal.label}: claude ${result.args.slice(0, -1).join(" ")} …`);
      return json(res, 200, { sessionId: result.sessionId, terminal: result.terminal.label });
    }
    if (head === "floors" && id && sub === "launch-status" && method === "POST") {
      const body = await readJson<{ state?: string; error?: string; pid?: number }>(req);
      if (!state.floors[id]) return json(res, 200, { ok: false });
      if (body.state !== "running" && body.state !== "failed" && body.state !== "closed") throw new HttpError(400, "bad state");
      const pid = Number.isInteger(body.pid) && body.pid! > 0 ? body.pid : undefined;
      emit({ kind: "floor_launch_status", ts: Date.now(), sessionId: id, state: body.state, error: body.error?.slice(0, 300), pid });
      return json(res, 200, { ok: true });
    }
    if (head === "floors" && id && sub === "reopen" && method === "POST") {
      const floor = state.floors[id];
      if (!floor) throw new HttpError(404, "no such floor");
      if (!isSessionId(id)) throw new HttpError(400, "this floor has no Claude Code session to resume");
      if (!floor.endedAt && (floor.launch?.state === "running" || floor.launch?.state === "starting")) throw new HttpError(409, "this floor is already open in a terminal");
      const cwd = floor.sessionCwd ?? floor.cwd;
      if (!cwd || !fs.existsSync(cwd)) throw new HttpError(400, `the floor's folder no longer exists: ${cwd}`);
      const agentFlag = floor.launch?.agent ?? null;
      // Resume only a session whose transcript is on disk (a session that never got a message, or was killed
      // before Claude Code saved it, has nothing to resume): otherwise start it fresh under the same id.
      const resume = !!floor.transcriptPath && fs.existsSync(floor.transcriptPath);
      const result = await launchFloor({ cwd, agentFlag, title: floor.name, name: floor.name }, { sessionId: id, resume }, opts.launchDeps).catch((e: Error) => {
        throw new HttpError(500, `could not open a terminal: ${e.message}`);
      });
      emit({ kind: "floor_launch", ts: Date.now(), sessionId: id, cwd: floor.cwd, name: floor.name, agent: agentFlag, terminal: result.terminal.label, resume: true });
      return json(res, 200, { sessionId: id, terminal: result.terminal.label });
    }
    if (head === "floors" && id) {
      const floor = state.floors[id];
      if (!floor) throw new HttpError(404, "no such floor");
      if (method === "POST") {
        const body = await readJson<{ name?: string }>(req);
        const name = String(body.name ?? "").trim().slice(0, 60);
        if (!name) throw new HttpError(400, "name is required");
        emit({ kind: "floor_rename", ts: Date.now(), sessionId: id, name });
        return json(res, 200, { ok: true });
      }
      if (method === "DELETE") {
        delete state.floors[id];
        for (const a of Object.values(state.agents)) if (a.sessionId === id) delete state.agents[a.key];
        scheduleStateBroadcast();
        return json(res, 200, { ok: true });
      }
    }
    if (head === "roster") {
      if (id === "preview" && method === "POST") {
        // Compile with unsaved edits: replace (or add) one template, then resolve the whole roster.
        const body = await readJson<{ template: AgentTemplate }>(req);
        const t = parseTemplate(body.template as unknown as Record<string, unknown>);
        const templates = roster.templates.filter((x) => x.id !== t.id).concat(t);
        const r = resolveRoster(templates);
        const resolved = r.resolved[t.id];
        return json(res, 200, { resolved: resolved ?? null, errors: r.errors[t.id] ?? [], markdown: resolved && !resolved.abstract ? compileAgent(resolved) : null });
      }
      if (id === "sync" && method === "POST") {
        const body = await readJson<{ target?: "user" | "project"; projectDir?: string; includeBuiltIn?: boolean }>(req);
        const target = body.target === "project" ? "project" : "user";
        const builtIn = new Set(roster.builtInIds);
        const userIds = new Set(roster.templates.filter((t) => !t.builtIn).map((t) => t.id));
        const agents = Object.values(roster.resolved).filter((a) => body.includeBuiltIn || userIds.has(a.id) || !builtIn.has(a.id));
        const result = syncAgents(agents, agentsDirFor(target, body.projectDir), { prune: true });
        return json(res, 200, result);
      }
      if (id === "export" && method === "POST") {
        const body = await readJson<{ outDir?: string; name?: string; ids?: string[] }>(req);
        if (!body.outDir) throw new HttpError(400, "outDir is required");
        const ids = new Set(body.ids?.length ? body.ids : Object.keys(roster.resolved));
        const agents = Object.values(roster.resolved).filter((a) => ids.has(a.id));
        const needed = new Set(agents.flatMap((a) => a.chain));
        const templates = roster.templates.filter((t) => needed.has(t.id));
        return json(res, 200, exportRosterPlugin({ outDir: body.outDir, name: body.name ?? "my-office-roster", agents, templates }));
      }
      if (id && method === "PUT") {
        const body = await readJson<{ template: AgentTemplate }>(req);
        const t = parseTemplate(body.template as unknown as Record<string, unknown>);
        if (t.id !== id) throw new HttpError(400, "template id does not match the URL");
        saveUserTemplate(t);
        reloadRoster();
        return json(res, 200, { ok: true, errors: roster.errors[id] ?? [] });
      }
      if (id && method === "DELETE") {
        const removed = deleteUserTemplate(id);
        reloadRoster();
        return json(res, removed ? 200 : 404, { ok: removed });
      }
    }
    if (head === "layouts") {
      if (id && method === "PUT") {
        const body = await readJson<Layout>(req);
        if (body.id !== id) throw new HttpError(400, "layout id does not match the URL");
        const err = validateLayout(body);
        if (err) throw new HttpError(400, err);
        saveLayout(body);
        layouts = loadLayouts();
        broadcast(layoutsMessage());
        return json(res, 200, { ok: true });
      }
      if (id && method === "DELETE") {
        const ok = deleteLayout(id);
        layouts = loadLayouts();
        if (settings.activeLayoutId === id) {
          settings.activeLayoutId = "default";
          saveSettings(settings);
        }
        broadcast(layoutsMessage());
        return json(res, ok ? 200 : 404, { ok });
      }
    }
    if (head === "shutdown" && method === "POST") {
      json(res, 200, { ok: true });
      setTimeout(() => opts.onShutdown?.(), 50);
      return;
    }
    throw new HttpError(404, "not found");
  }

  // ---------------------------------------------------------------- Directory catalog: skills and script tools
  async function catalogRoute(head: string, id: string | undefined, sub: string | undefined, method: string, url: URL, req: http.IncomingMessage, res: http.ServerResponse) {
    const project = projectDir(url.searchParams.get("project"));
    if (head === "mcp") return mcpRoute(id, sub, method, url, req, res, project);
    if (head === "skills") {
      if (!id && method === "GET") return json(res, 200, { skills: await listSkills(project, opts.launchDeps?.plugins) });
      const scope = id as WritableScope;
      const name = sub ?? "";
      if (scope !== "user" && scope !== "project") throw new HttpError(400, "skills can be changed in user or project scope only");
      if (method === "POST" && url.pathname.endsWith("/files")) {
        const body = await readJson<{ source: string }>(req);
        return json(res, 200, { skill: attachSkillFile(scope, name, String(body.source ?? ""), project) });
      }
      if (method === "PUT") {
        const body = await readJson<{ doc: SkillDoc; from?: { scope: WritableScope; name: string } }>(req);
        if (!body.doc || body.doc.name !== name) throw new HttpError(400, "the skill name in the URL and the body must match");
        return json(res, 200, { skill: saveSkill(scope, { ...body.doc, extra: body.doc.extra ?? {}, allowedTools: body.doc.allowedTools ?? [] }, project, body.from) });
      }
      if (method === "DELETE") {
        deleteSkill(scope, name, project);
        return json(res, 200, { ok: true });
      }
      throw new HttpError(404, "not found");
    }
    // tools
    if (!id && method === "GET") {
      const perms = permissionLevels(project);
      const builtIn = BUILT_IN_TOOLS.map((name) => ({ name, level: perms.level(name) }));
      return json(res, 200, { builtIn, scripts: loadScriptTools(), sources: perms.sources, project: project ?? null });
    }
    if (id === "test" && method === "POST") {
      const body = await readJson<{ tool: ScriptTool; values?: Record<string, unknown> }>(req);
      const errors = validateScriptTool({ ...body.tool, name: body.tool?.name || "test", description: body.tool?.description || "test run" });
      if (errors.length) throw new HttpError(400, errors.join("; "));
      const run = await runScriptTool(body.tool, body.values ?? {}, scriptCwd(body.tool, project), { timeoutMs: 30_000, env: cleanEnv(process.env) });
      return json(res, 200, run);
    }
    if (id && method === "PUT") {
      // PUT tools/<name> saves the tool now called <name> (it may rename it); { create: true } adds a new one.
      const body = await readJson<{ tool: ScriptTool; create?: boolean }>(req);
      return json(res, 200, { tool: saveScriptTool(body.tool, body.create ? undefined : id) });
    }
    if (id && method === "DELETE") {
      deleteScriptTool(id);
      return json(res, 200, { ok: true });
    }
    throw new HttpError(404, "not found");
  }

  // ---------------------------------------------------------------- MCP servers
  async function mcpRoute(id: string | undefined, sub: string | undefined, method: string, url: URL, req: http.IncomingMessage, res: http.ServerResponse, project?: string) {
    const cli: ClaudeCli = opts.claudeCli ?? runClaudeCli;
    const plugins = opts.launchDeps?.plugins;
    const action = url.pathname.split("/").filter(Boolean)[4];
    if (!id && method === "GET") return json(res, 200, { servers: await listMcpServers(project, plugins), project: project ?? null });
    if (id === "test" && method === "POST") {
      const body = await readJson<{ config?: McpConfig; scope?: string; name?: string; keepFrom?: { scope: string; name: string } }>(req);
      let config = body.config;
      let root: string | undefined;
      const stored = async (scope: string, name: string) => (await readMcpConfigs(project, plugins)).find((c) => c.scope === scope && c.name === name);
      if (!config && body.scope && body.name) {
        const found = await stored(body.scope, body.name);
        if (!found) throw new HttpError(404, `server ${body.name} not found`);
        config = found.config;
        root = found.root;
      } else if (config && body.keepFrom) config = keepSecrets(config, (await stored(body.keepFrom.scope, body.keepFrom.name))?.config);
      if (!config) throw new HttpError(400, "nothing to test");
      return json(res, 200, await testMcpServer(config, { cwd: project ?? os.homedir(), pluginRoot: root }));
    }
    const scope = id as "user" | "project" | "local";
    const name = sub ?? "";
    if (!["user", "project", "local"].includes(scope)) throw new HttpError(400, "servers can be changed in user, project or local scope only");
    if (action === "secret" && method === "GET") return json(res, 200, { value: await secretValue(scope, name, url.searchParams.get("key") ?? "", project) });
    if (action === "levels" && method === "PUT") {
      const body = await readJson<{ levels: Record<string, ToolLevel> }>(req);
      setToolLevels(settingsFileFor(scope, project), name, body.levels ?? {});
      return json(res, 200, { ok: true });
    }
    if (!action && method === "PUT") {
      if (scope === "local") throw new HttpError(400, "local servers are changed in Claude Code (claude mcp)");
      const body = await readJson<{ config: McpConfig; secretKeys?: string[]; replace?: boolean; levels?: Record<string, ToolLevel>; previous?: { scope: string; name: string } }>(req);
      // Masked values that weren't retyped keep their real value.
      const previous = body.previous ? (await readMcpConfigs(project, plugins)).find((c) => c.scope === body.previous!.scope && c.name === body.previous!.name) : undefined;
      const config = keepSecrets(body.config, previous?.config);
      if (previous && (previous.name !== name || previous.scope !== scope) && (previous.scope === "user" || previous.scope === "project")) await removeMcpServer(cli, previous.name, previous.scope, project);
      const result = await saveMcpServer(cli, { name, scope, config, secretKeys: body.secretKeys, replace: body.replace || (previous?.name === name && previous?.scope === scope) }, project);
      if (body.levels) setToolLevels(settingsFileFor(scope, project), name, body.levels);
      log(`saved MCP server ${name} (${scope})`);
      return json(res, 200, result);
    }
    if (!action && method === "DELETE") {
      await removeMcpServer(cli, name, scope, project);
      log(`removed MCP server ${name} (${scope})`);
      return json(res, 200, { ok: true });
    }
    throw new HttpError(404, "not found");
  }

  // ---------------------------------------------------------------- static web UI
  function serveStatic(res: http.ServerResponse, url: URL) {
    const root = paths.web;
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/" || !path.extname(rel)) rel = "/index.html";
    const file = path.resolve(root, "." + rel);
    if (!file.startsWith(path.resolve(root) + path.sep)) throw new HttpError(403, "forbidden");
    if (!fs.existsSync(file)) {
      if (rel === "/index.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end("<h1>Claude Workspace</h1><p>The web UI is not built yet. Run <code>npm run build</code> in the claude-office repository.</p>");
      }
      throw new HttpError(404, "not found");
    }
    const headers: Record<string, string> = { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" };
    headers["cache-control"] = rel.startsWith("/assets/") ? "public, max-age=31536000, immutable" : rel.startsWith("/fonts/") ? "public, max-age=86400" : "no-store";
    if (rel === "/index.html") {
      headers["content-security-policy"] = "default-src 'self'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:";
      headers["x-frame-options"] = "DENY";
    }
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  }

  // ---------------------------------------------------------------- server
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    try {
      if (!hostOk(req)) throw new HttpError(421, "unexpected Host header");
      if (url.pathname === "/api/health") return json(res, 200, { ok: true, name: "claude-office", version: OFFICE_VERSION, pid: process.pid, pending: broker.size });
      if (req.method === "POST" && url.pathname === "/hook/event") return await handleHookEvent(req, res);
      if (req.method === "POST" && url.pathname === "/hook/permission") return await handleHookPermission(req, res);
      if (req.method === "POST" && url.pathname === "/mcp/ask") return await handleMcpAsk(req, res);
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
      if (req.method === "GET" || req.method === "HEAD") return serveStatic(res, url);
      throw new HttpError(405, "method not allowed");
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) log(`error ${req.method} ${url.pathname}: ${(e as Error).stack ?? e}`);
      if (!res.headersSent) json(res, status, { error: (e as Error).message });
      else res.end();
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const origin = String(req.headers.origin ?? "");
    const originOk = !origin || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin);
    if (url.pathname !== "/ws" || !hostOk(req) || !originOk || !authed(req, url)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      clients.add(ws);
      ws.on("close", () => clients.delete(ws));
      send(ws, { type: "hello", version: OFFICE_VERSION, home: os.homedir() });
      send(ws, { type: "state", state });
      send(ws, rosterMessage());
      send(ws, layoutsMessage());
      send(ws, settingsMessage());
    });
  });

  // A terminal tab closed with its ✕ (or a killed launcher) never reports back: check the launcher is alive.
  const liveness = setInterval(() => {
    for (const f of Object.values(state.floors)) {
      const pid = f.launch?.pid;
      if (!pid || (f.launch!.state !== "running" && f.launch!.state !== "starting")) continue;
      try {
        process.kill(pid, 0);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ESRCH") emit({ kind: "floor_launch_status", ts: Date.now(), sessionId: f.sessionId, state: "closed" });
      }
    }
  }, opts.livenessMs ?? 5000);

  // Fade finished agents and refresh "quiet since" labels even when no hooks arrive.
  const tick = setInterval(() => clients.size && broadcast({ type: "tick", now: Date.now() }), 15_000);

  return {
    token,
    server,
    broker,
    state,
    listen: () =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(opts.port, opts.host ?? "127.0.0.1", () => resolve());
      }),
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(tick);
        clearInterval(liveness);
        broker.passAll();
        for (const ws of clients) ws.close();
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}

function findLastIndex<T>(arr: T[], pred: (x: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i])) return i;
  return -1;
}

function safeEqual(a: string, b: string) {
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
