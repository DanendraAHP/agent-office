// AI builder helpers: draft an agent template or a skill from the EM's description by running the EM's own
// Claude Code headless (`claude -p`) with no tools, hooks off, no saved session, and a JSON schema.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CLAUDE_COLORS, SKILL_NAME_RE, type AgentTemplate } from "@claude-office/shared";
import { CatalogError } from "./catalog.ts";
import { cleanEnv } from "./launcher.ts";
import { dataDir } from "./paths.ts";

export type BuilderKind = "agent" | "skill";

export interface BuilderRequest {
  kind: BuilderKind;
  /** The conversation so far, oldest first; the last entry is the EM's newest message. */
  messages: Array<{ role: "user" | "assistant"; text: string }>;
  /** The current draft the EM sees (agent template fields, or a skill draft). */
  draft?: unknown;
  /** What exists, so the model picks real names. */
  context?: {
    roster?: Array<{ id: string; displayName: string; abstract?: boolean; extends?: string; description?: string; model?: string; tools?: string[] | "all"; skills?: string[] }>;
    skills?: Array<{ name: string; description: string }>;
    scripts?: Array<{ name: string; description: string; risk: string }>;
    mcp?: Array<{ name: string; tools: string[] }>;
    rooms?: Array<{ id: string; name: string }>;
    builtInTools?: string[];
  };
}

export interface SkillDraft {
  name: string;
  description: string;
  instructions: string;
  allowedTools: string[];
  shouldTrigger: string[];
  shouldNotTrigger: string[];
}

export interface BuilderResult {
  note: string;
  draft: AgentTemplate | SkillDraft;
  /** One short reason per field the model set or changed. */
  reasons: Record<string, string>;
  ms: number;
}

/** Runs `claude` with these arguments and stdin; resolves to stdout. Replaced in tests. */
export type ClaudeRunner = (args: string[], input: string, opts: { cwd: string; signal?: AbortSignal; timeoutMs: number }) => Promise<string>;

const MODELS = ["", "sonnet", "opus", "haiku", "fable"];
const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"];
const PERMISSION_MODES = ["", "default", "acceptEdits", "auto", "dontAsk", "plan"];
const AGENT_FIELDS = ["displayName", "id", "extends", "description", "kind", "room", "color", "model", "effort", "toolsAdd", "toolsRemove", "skills", "mcpServers", "isolation", "permissionMode", "prompt"];
const SKILL_FIELDS = ["name", "description", "instructions", "allowedTools", "shouldTrigger", "shouldNotTrigger"];

const str = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra });
const list = (description: string) => ({ type: "array", items: { type: "string" }, description });
const reasons = (fields: string[]) => ({
  type: "object",
  description: "One short sentence per field you set or changed, saying why (\"\" for fields you left alone).",
  properties: Object.fromEntries(fields.map((f) => [f, { type: "string" }])),
  required: fields,
  additionalProperties: false,
});

export const AGENT_SCHEMA = {
  type: "object",
  properties: {
    note: str("To the EM, 1-3 plain sentences: what you based the agent on and what you changed this time."),
    agent: {
      type: "object",
      properties: {
        displayName: str("Human name, e.g. Postgres Migrator"),
        id: str("lowercase-dashed id, e.g. postgres-migrator"),
        extends: str("id of the roster template it builds on, or \"\""),
        description: str("When Claude should delegate to this agent (Claude reads it to decide)"),
        kind: str("worker, reviewer or lead", { enum: ["worker", "reviewer", "lead"] }),
        room: str("room id where it sits, or \"\" to inherit"),
        color: str("color, or \"\" to inherit", { enum: ["", ...CLAUDE_COLORS] }),
        model: str("\"\" to inherit, or sonnet / opus / haiku / fable", { enum: MODELS }),
        effort: str("\"\" to inherit, or an effort level", { enum: EFFORTS }),
        toolsAdd: list("tools added on top of the parent's (exact names)"),
        toolsRemove: list("inherited tools this agent drops"),
        skills: list("skill names it adds"),
        mcpServers: list("MCP server names it adds"),
        isolation: { type: "boolean", description: "true: works in its own git worktree" },
        permissionMode: str("\"\" to inherit, or a permission mode", { enum: PERMISSION_MODES }),
        prompt: str("This agent's own instructions (the parent's are inherited): short rules in the second person"),
      },
      required: AGENT_FIELDS,
      additionalProperties: false,
    },
    reasons: reasons(AGENT_FIELDS),
  },
  required: ["note", "agent", "reasons"],
  additionalProperties: false,
};

export const SKILL_SCHEMA = {
  type: "object",
  properties: {
    note: str("To the EM, 1-3 plain sentences: what you drafted or changed."),
    skill: {
      type: "object",
      properties: {
        name: str("lowercase-dashed name, e.g. release-notes"),
        description: str("When to use: Claude reads this to decide whether to load the skill"),
        instructions: str("The skill's instructions in markdown, usually a short title and numbered steps; no examples section"),
        allowedTools: list("tools the skill may use without asking while loaded (exact names)"),
        shouldTrigger: list("2-3 example requests that should load this skill"),
        shouldNotTrigger: list("1 example request that looks similar but should not"),
      },
      required: SKILL_FIELDS,
      additionalProperties: false,
    },
    reasons: reasons(["name", "description", "instructions", "allowedTools", "triggers"]),
  },
  required: ["note", "skill", "reasons"],
  additionalProperties: false,
};

const AGENT_SYSTEM = `You help an Engineering Manager (the EM) build Claude Code subagents for their team in Claude Workspace.
An agent is a template: it can extend another template and then inherits its tools, skills, MCP servers, model and instructions; it adds or removes on top.
Rules:
- Answer only through the structured output.
- Build on what exists: prefer extending a fitting base template from the roster; use only tool, skill and MCP server names from the catalog unless the EM names others.
- On a follow-up, change only what the EM asked for (and what that requires); keep every other field exactly as in the current draft.
- Model: leave it "" (inherit) unless the EM asks or the job clearly calls for one: haiku for fast routine work, opus for deep reasoning.
- Read-only roles (reviewers) drop Edit and Write. Risky roles that change code can work in their own git worktree.
- Instructions: a few short rules in the second person, no preamble, nothing the parent already says.
- The description says when Claude should hand work to this agent.`;

const SKILL_SYSTEM = `You help an Engineering Manager (the EM) write Claude Code skills: a SKILL.md with a "when to use" description and instructions Claude loads when a request matches.
Rules:
- Answer only through the structured output.
- On a follow-up, change only what the EM asked for (and what that requires); keep every other field exactly as in the current draft.
- The description is specific enough that Claude loads the skill for the right requests and not for near misses.
- Instructions: a short markdown title and numbered steps in plain words; no examples section (examples go in shouldTrigger / shouldNotTrigger).
- allowedTools: only what the steps need, using names from the catalog.`;

/** The prompt sent on stdin: what exists, the current draft and the conversation. */
export function builderPrompt(req: BuilderRequest): string {
  const c = req.context ?? {};
  const sections: string[] = [];
  if (req.kind === "agent") {
    sections.push(`## Roster (templates that exist)\n${JSON.stringify(c.roster ?? [], null, 0)}`);
    sections.push(`## Rooms\n${JSON.stringify(c.rooms ?? [])}`);
  }
  sections.push(`## Catalog\nBuilt-in tools: ${(c.builtInTools ?? []).join(", ")}\nScript tools (use as mcp__plugin_claude-office_office__<name>): ${JSON.stringify(c.scripts ?? [])}\nMCP servers and their tools (use as mcp__<server>__<tool>): ${JSON.stringify(c.mcp ?? [])}\nSkills: ${JSON.stringify(c.skills ?? [])}`);
  sections.push(`## Current draft\n${req.draft ? JSON.stringify(req.draft, null, 0) : "(none yet: this is the first draft)"}`);
  const history = req.messages.slice(0, -1).map((m) => `${m.role === "user" ? "EM" : "You"}: ${m.text}`);
  if (history.length) sections.push(`## Conversation so far\n${history.join("\n")}`);
  sections.push(`## The EM's newest message\n${req.messages[req.messages.length - 1]?.text ?? ""}`);
  return sections.join("\n\n");
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(String).map((x) => x.trim()).filter(Boolean))] : []);

/** Turn the model's agent into a template the roster accepts; drop references to things that don't exist. */
export function normalizeAgent(raw: Record<string, any>, ctx: BuilderRequest["context"] = {}): AgentTemplate {
  const ids = new Set((ctx.roster ?? []).map((r) => r.id));
  const rooms = new Set((ctx.rooms ?? []).map((r) => r.id));
  const pick = <T extends string>(v: unknown, allowed: readonly string[]) => (typeof v === "string" && v && allowed.includes(v) ? (v as T) : undefined);
  const id = slug(String(raw.id || raw.displayName || "new-agent")) || "new-agent";
  const add = strings(raw.toolsAdd);
  const remove = strings(raw.toolsRemove);
  const t: AgentTemplate = {
    id,
    displayName: String(raw.displayName || id).trim().slice(0, 60),
    extends: typeof raw.extends === "string" && ids.has(raw.extends) && raw.extends !== id ? raw.extends : undefined,
    description: String(raw.description ?? "").trim() || undefined,
    kind: pick(raw.kind, ["worker", "reviewer", "lead"]),
    room: typeof raw.room === "string" && rooms.has(raw.room) ? raw.room : undefined,
    color: pick(raw.color, CLAUDE_COLORS),
    model: pick(raw.model, MODELS),
    effort: pick(raw.effort, EFFORTS),
    tools: add.length || remove.length ? { add, remove } : undefined,
    skills: strings(raw.skills).length ? strings(raw.skills) : undefined,
    mcpServers: strings(raw.mcpServers).length ? strings(raw.mcpServers) : undefined,
    isolation: raw.isolation === true ? "worktree" : undefined,
    permissionMode: pick(raw.permissionMode, PERMISSION_MODES),
    prompt: String(raw.prompt ?? "").trim() || undefined,
  };
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as unknown as AgentTemplate;
}

export function normalizeSkill(raw: Record<string, any>): SkillDraft {
  const name = slug(String(raw.name || "new-skill")).slice(0, 64);
  return {
    name: SKILL_NAME_RE.test(name) ? name : "new-skill",
    description: String(raw.description ?? "").trim(),
    instructions: String(raw.instructions ?? "").trim(),
    allowedTools: strings(raw.allowedTools),
    shouldTrigger: strings(raw.shouldTrigger).slice(0, 5),
    shouldNotTrigger: strings(raw.shouldNotTrigger).slice(0, 3),
  };
}

/** Run `claude` without a shell (it is a native .exe or a script on PATH); stdin carries the prompt. */
export const runClaudeHeadless: ClaudeRunner = (args, input, opts) =>
  new Promise((resolve, reject) => {
    const start = (cmd: string, argv: string[], fallback: boolean) => {
      const child = spawn(cmd, argv, { cwd: opts.cwd, env: cleanEnv(process.env), shell: false, windowsHide: true });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
        fn();
      };
      const onAbort = () => {
        child.kill();
        finish(() => reject(new CatalogError(499, "stopped")));
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(() => reject(new CatalogError(504, `Claude took longer than ${Math.round(opts.timeoutMs / 1000)} s`)));
      }, opts.timeoutMs);
      opts.signal?.addEventListener("abort", onAbort);
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("error", (e: NodeJS.ErrnoException) => {
        // An npm install of Claude Code is a .cmd shim on Windows; only cmd.exe starts it. The arguments
        // are ours (no user text): the prompt goes through stdin.
        if (fallback && process.platform === "win32" && e.code === "ENOENT") {
          settled = true;
          clearTimeout(timer);
          opts.signal?.removeEventListener("abort", onAbort);
          return start("cmd.exe", ["/d", "/s", "/c", "claude", ...argv], false);
        }
        finish(() => reject(new CatalogError(502, `couldn't run claude: ${e.code ?? e.message}`)));
      });
      child.on("close", (code) => finish(() => (code === 0 || stdout.trim().startsWith("{") ? resolve(stdout) : reject(new CatalogError(502, (stderr || stdout).trim().slice(0, 400) || `claude exited with ${code}`)))));
      child.stdin.end(input);
    };
    start("claude", args, true);
  });

/** Draft (or refine) an agent or skill with the EM's Claude Code. */
export async function draftWithClaude(req: BuilderRequest, opts: { run?: ClaudeRunner; signal?: AbortSignal; onSession?: (id: string) => void; model?: string } = {}): Promise<BuilderResult> {
  if (req.kind !== "agent" && req.kind !== "skill") throw new CatalogError(400, "kind must be agent or skill");
  if (!req.messages?.length || !req.messages[req.messages.length - 1].text?.trim()) throw new CatalogError(400, "say what you need first");
  const cwd = path.join(dataDir, "builder");
  fs.mkdirSync(cwd, { recursive: true });
  const sessionId = crypto.randomUUID();
  opts.onSession?.(sessionId);
  const schema = req.kind === "agent" ? AGENT_SCHEMA : SKILL_SCHEMA;
  // The system prompt and settings go in files, so the command line holds only paths and the schema:
  // safe to pass through cmd.exe when Claude Code is an npm .cmd shim.
  const systemFile = path.join(cwd, `${req.kind}-system.md`);
  const settingsFile = path.join(cwd, "settings.json");
  fs.writeFileSync(systemFile, req.kind === "agent" ? AGENT_SYSTEM : SKILL_SYSTEM);
  fs.writeFileSync(settingsFile, JSON.stringify({ disableAllHooks: true }));
  const args = [
    "-p",
    "--model", opts.model ?? "opus",
    "--tools", "",
    "--no-session-persistence",
    "--session-id", sessionId,
    // No hooks: the draft run must not show up as a floor or trigger the EM's own hooks.
    "--settings", settingsFile,
    "--output-format", "json",
    "--system-prompt-file", systemFile,
    "--json-schema", JSON.stringify(schema),
  ];
  const started = Date.now();
  const stdout = await (opts.run ?? runClaudeHeadless)(args, builderPrompt(req), { cwd, signal: opts.signal, timeoutMs: 180_000 });
  let out: any;
  try {
    out = JSON.parse(stdout);
  } catch {
    throw new CatalogError(502, "Claude's answer wasn't JSON");
  }
  if (out.is_error) throw new CatalogError(502, String(out.result || out.api_error_status || "Claude couldn't draft this").slice(0, 400));
  let body = out.structured_output;
  if (!body && typeof out.result === "string") {
    try {
      body = JSON.parse(out.result.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch {
      // fall through
    }
  }
  if (!body || typeof body !== "object") throw new CatalogError(502, "Claude didn't return a draft");
  const draft = req.kind === "agent" ? normalizeAgent(body.agent ?? {}, req.context) : normalizeSkill(body.skill ?? {});
  const reasonsOut = Object.fromEntries(Object.entries((body.reasons ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, String(v).trim()]));
  return { note: String(body.note ?? "").trim(), draft, reasons: reasonsOut, ms: Date.now() - started };
}
