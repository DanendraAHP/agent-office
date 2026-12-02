// Claude Office MCP server (stdio, bundled to <plugin>/dist/mcp.mjs). Gives agents:
//   status  – set the agent's label in the office (the PreToolUse hook carries it; this just says ok)
//   ask_em  – ask the Engineering Manager a question and wait for the answer from the office inbox
//   one tool per script tool the EM registered in the Directory (~/.claude-office/tools/*.json)
// A minimal JSON-RPC implementation keeps the plugin free of dependencies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { OFFICE_PORT, OFFICE_VERSION } from "@claude-office/shared/constants";
import { formatRun, runScriptTool } from "@claude-office/shared/runScript";
import { inputSchema, RESERVED_TOOL_NAMES, SCRIPT_NAME_RE, toolDescription, type ScriptTool } from "@claude-office/shared/scriptTools";

const toolsDir = path.join(process.env.CLAUDE_OFFICE_HOME ?? path.join(os.homedir(), ".claude-office"), "tools");
/** Script tools run for up to two minutes. */
const SCRIPT_TIMEOUT_MS = 120_000;

function loadScriptTools(): ScriptTool[] {
  try {
    return fs
      .readdirSync(toolsDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(toolsDir, f), "utf8")) as ScriptTool;
        } catch {
          return null;
        }
      })
      .filter((t): t is ScriptTool => !!t && SCRIPT_NAME_RE.test(t.name) && !RESERVED_TOOL_NAMES.includes(t.name) && typeof t.command === "string");
  } catch {
    return [];
  }
}

const scriptToolSpec = (t: ScriptTool) => ({
  name: t.name,
  description: t.risk === "deny" ? `${toolDescription(t)}\n(Turned off by the EM: calls are refused.)` : toolDescription(t),
  inputSchema: inputSchema(t),
  annotations: { readOnlyHint: false, openWorldHint: false },
});

/** The project the session runs in: Claude Code starts MCP servers there. */
const projectDir = () => process.env.CLAUDE_PROJECT_DIR ?? process.cwd();

async function runScript(t: ScriptTool, args: Json) {
  if (t.risk === "deny") return text(`The EM turned the ${t.name} tool off in Claude Workspace. Don't try to run its command another way; say in your reply that you needed it.`, true);
  const cwd = t.cwd && t.cwd !== "<project>" ? path.resolve(projectDir(), t.cwd) : projectDir();
  const run = await runScriptTool(t, args, cwd, { timeoutMs: SCRIPT_TIMEOUT_MS });
  // A non-zero exit is a normal result (a linter that found problems), not a tool error.
  return text(formatRun(run), !!run.error);
}

const port = Number(process.env.CLAUDE_OFFICE_PORT ?? OFFICE_PORT);
const base = `http://127.0.0.1:${port}`;

const TOOLS = [
  {
    name: "status",
    description:
      "Show a short status (six words or fewer) above your character in Claude Office, for example \"writing migration + rollback\". Call it when you start a distinct step. It never blocks.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "Status text, six words or fewer" } },
      required: ["text"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "ask_em",
    description:
      "Ask the Engineering Manager (the human) a decision question in the Claude Office inbox and wait for the answer. Use it for decisions only the EM can make: scope, risky or irreversible actions, or a choice between approaches. Give two to four short options.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "One clear question" },
        options: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4, description: "Short answer options" },
      },
      required: ["question", "options"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

type Json = Record<string, any>;
const write = (msg: Json) => process.stdout.write(JSON.stringify(msg) + "\n");
const reply = (id: unknown, result: Json) => write({ jsonrpc: "2.0", id, result });
const fail = (id: unknown, code: number, message: string) => write({ jsonrpc: "2.0", id, error: { code, message } });
const text = (t: string, isError = false) => ({ content: [{ type: "text", text: t }], ...(isError ? { isError: true } : {}) });

async function askEm(args: Json) {
  const question = String(args.question ?? "").trim();
  const options = Array.isArray(args.options) ? args.options.map(String) : [];
  if (!question) return text("ask_em needs a question.", true);
  try {
    const res = await fetch(`${base}/mcp/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, options }),
      signal: AbortSignal.timeout(300_000),
    });
    if (!res.ok) throw new Error(`office answered HTTP ${res.status}`);
    const body = (await res.json()) as { answer: string | null; note?: string | null; timeout?: boolean };
    if (body.timeout) return text("The EM did not answer in time. Ask the user this question directly in your reply, or continue with the safest option and say which one you chose.");
    if (body.answer == null) return text(`The EM declined to choose. ${body.note ?? ""}`.trim());
    return text(`The EM answered: "${body.answer}".${body.note ? ` Note from the EM: ${body.note}` : ""}`);
  } catch (e) {
    return text(`Claude Office is not reachable (${(e as Error).message}). Ask the user this question directly in your reply instead.`);
  }
}

async function handle(msg: Json) {
  const { id, method, params = {} } = msg;
  const isRequest = id !== undefined && id !== null;
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: params.protocolVersion ?? "2025-06-18",
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "claude-office", version: OFFICE_VERSION },
        instructions: "Claude Office tools: report a short status with `status`; ask the Engineering Manager a decision with `ask_em`. Other tools here are scripts the EM registered for this team.",
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools: [...TOOLS, ...loadScriptTools().map(scriptToolSpec)] });
    case "tools/call": {
      const name = params.name;
      if (name === "status") return reply(id, text("ok"));
      if (name === "ask_em") return reply(id, await askEm(params.arguments ?? {}));
      const script = loadScriptTools().find((t) => t.name === name);
      if (script) return reply(id, await runScript(script, params.arguments ?? {}));
      return fail(id, -32602, `unknown tool: ${name}`);
    }
    default:
      if (isRequest) fail(id, -32601, `method not found: ${method}`);
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg: Json;
  try {
    msg = JSON.parse(line);
  } catch {
    return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
  }
  handle(msg).catch((e) => msg.id != null && fail(msg.id, -32603, (e as Error).message));
});
rl.on("close", () => process.exit(0));

// Tell Claude Code when the EM adds, changes or removes a script tool.
let notifyTimer: NodeJS.Timeout | undefined;
try {
  fs.mkdirSync(toolsDir, { recursive: true });
  fs.watch(toolsDir, () => {
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => write({ jsonrpc: "2.0", method: "notifications/tools/list_changed" }), 300);
  });
} catch {
  // Can't watch the folder: new script tools show up in the next session.
}
