import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);

// packages/mcp/src/index.ts
import fs2 from "node:fs";
import path2 from "node:path";
import readline from "node:readline";

// packages/shared/src/constants.ts
var OFFICE_PORT = 47821;
var OFFICE_VERSION = "0.1.0";

// packages/shared/src/home.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
function officeEnv(name) {
  return process.env[`AGENT_OFFICE_${name}`] ?? process.env[`CLAUDE_OFFICE_${name}`];
}
function officeHome(home = os.homedir(), exists = fs.existsSync) {
  const set = officeEnv("HOME");
  if (set) return set;
  const current = path.join(home, ".agent-office");
  const legacy = path.join(home, ".claude-office");
  return !exists(current) && exists(legacy) ? legacy : current;
}

// packages/shared/src/runScript.ts
import { spawn } from "node:child_process";

// packages/shared/src/scriptTools.ts
var RESERVED_TOOL_NAMES = ["status", "ask_em"];
var SCRIPT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
var PLACEHOLDER_RE = /\{([a-z][a-z0-9_]{0,30})\}/g;
var UNSAFE_ARG = /[&|<>^"`;$%\n\r]/;
function placeholders(command) {
  return [...new Set([...command.matchAll(PLACEHOLDER_RE)].map((m) => m[1]))];
}
function tokenize(command) {
  const tokens = [];
  let cur = "";
  let quote = null;
  let has = false;
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (has || cur) tokens.push(cur);
      cur = "";
      has = false;
    } else cur += ch;
  }
  if (quote) return { error: "Command has an unclosed quote" };
  if (has || cur) tokens.push(cur);
  return { tokens };
}
function buildArgv(command, values) {
  const tok = tokenize(command);
  if ("error" in tok) return tok;
  const names = placeholders(command);
  const read = (k) => String(values[k] ?? "").trim();
  for (const k of names.length ? names : ["args"]) {
    const v = read(k);
    if (UNSAFE_ARG.test(v)) return { error: `"${k}" contains a character that isn't allowed in arguments (& | < > ^ " \` ; $ % or a line break)` };
  }
  const argv = [];
  for (const word of tok.tokens) {
    const whole = /^\{([a-z][a-z0-9_]{0,30})\}$/.exec(word);
    if (whole) {
      argv.push(...read(whole[1]).split(/\s+/).filter(Boolean));
      continue;
    }
    let bad = null;
    const replaced = word.replace(PLACEHOLDER_RE, (_, k) => {
      const v = read(k);
      if (/\s/.test(v)) bad = k;
      return v;
    });
    if (bad) return { error: `"${bad}" must be a single value without spaces here` };
    argv.push(replaced);
  }
  if (!names.length) argv.push(...read("args").split(/\s+/).filter(Boolean));
  if (!argv.length) return { error: "Nothing to run" };
  return { argv };
}
function inputSchema(t) {
  const names = placeholders(t.command);
  if (!names.length) {
    return {
      type: "object",
      properties: { args: { type: "string", description: t.argsHint || "Extra arguments, separated by spaces" } },
      additionalProperties: false
    };
  }
  return {
    type: "object",
    properties: Object.fromEntries(names.map((n) => [n, { type: "string", description: t.argsHint ? `${n}: ${t.argsHint}` : n }])),
    required: names,
    additionalProperties: false
  };
}
function toolDescription(t) {
  return `${t.description.trim()}
Runs: ${t.command}${t.argsHint ? `
Arguments: ${t.argsHint}` : ""}`;
}

// packages/shared/src/runScript.ts
var MAX_OUTPUT = 64 * 1024;
var cmdQuote = (a) => /[\s,;=]/.test(a) || a === "" ? `"${a}"` : a;
function runScriptTool(t, values, cwd, opts) {
  const built = buildArgv(t.command, values);
  if ("error" in built) return Promise.resolve({ argv: [], exitCode: null, durationMs: 0, output: "", truncated: false, timedOut: false, error: built.error });
  const argv = built.argv;
  const started = Date.now();
  const attempt = (command, args, allowFallback) => new Promise((resolve) => {
    let output = "";
    let truncated = false;
    let timedOut = false;
    let child;
    try {
      child = spawn(command, args, { cwd, shell: false, windowsHide: true, env: opts.env ?? process.env, windowsVerbatimArguments: command === "cmd.exe" });
    } catch (e) {
      return resolve(fallbackOr(e));
    }
    const add = (chunk) => {
      if (truncated) return;
      output += chunk.toString("utf8");
      if (output.length > MAX_OUTPUT) {
        output = output.slice(0, MAX_OUTPUT);
        truncated = true;
      }
    };
    child.stdout?.on("data", add);
    child.stderr?.on("data", add);
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, opts.timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve(fallbackOr(e));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ argv, exitCode: code, durationMs: Date.now() - started, output, truncated, timedOut });
    });
    function fallbackOr(e) {
      if (allowFallback && process.platform === "win32" && (e.code === "ENOENT" || e.code === "EINVAL")) {
        return attempt("cmd.exe", ["/d", "/s", "/c", `"${argv.map(cmdQuote).join(" ")}"`], false);
      }
      const hint = process.platform === "win32" && /\.sh$/i.test(argv[0]) ? " Shell scripts need bash on Windows: start the command with `bash`." : "";
      return { argv, exitCode: null, durationMs: Date.now() - started, output, truncated, timedOut, error: `Couldn't start ${argv[0]}: ${e.code ?? e.message}.${hint}` };
    }
  });
  return attempt(argv[0], argv.slice(1), true);
}
function formatRun(r) {
  if (r.error) return r.error;
  const status = r.timedOut ? "stopped: took too long" : `exit ${r.exitCode}`;
  return `${r.output.trimEnd()}${r.truncated ? "\n\u2026 output cut short" : ""}
${status} \xB7 ${(r.durationMs / 1e3).toFixed(2)} s`.trimStart();
}

// packages/mcp/src/index.ts
var toolsDir = path2.join(officeHome(), "tools");
var SCRIPT_TIMEOUT_MS = 12e4;
function loadScriptTools() {
  try {
    return fs2.readdirSync(toolsDir).filter((f) => f.endsWith(".json")).map((f) => {
      try {
        return JSON.parse(fs2.readFileSync(path2.join(toolsDir, f), "utf8"));
      } catch {
        return null;
      }
    }).filter((t) => !!t && SCRIPT_NAME_RE.test(t.name) && !RESERVED_TOOL_NAMES.includes(t.name) && typeof t.command === "string");
  } catch {
    return [];
  }
}
var scriptToolSpec = (t) => ({
  name: t.name,
  description: t.risk === "deny" ? `${toolDescription(t)}
(Turned off by the EM: calls are refused.)` : toolDescription(t),
  inputSchema: inputSchema(t),
  annotations: { readOnlyHint: false, openWorldHint: false }
});
var projectDir = () => process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
async function runScript(t, args) {
  if (t.risk === "deny") return text(`The EM turned the ${t.name} tool off in Claude Workspace. Don't try to run its command another way; say in your reply that you needed it.`, true);
  const cwd = t.cwd && t.cwd !== "<project>" ? path2.resolve(projectDir(), t.cwd) : projectDir();
  const run = await runScriptTool(t, args, cwd, { timeoutMs: SCRIPT_TIMEOUT_MS });
  return text(formatRun(run), !!run.error);
}
var port = Number(officeEnv("PORT") ?? OFFICE_PORT);
var base = `http://127.0.0.1:${port}`;
var TOOLS = [
  {
    name: "status",
    description: 'Show a short status (six words or fewer) above your character in Agent Office, for example "writing migration + rollback". Call it when you start a distinct step. It never blocks.',
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "Status text, six words or fewer" } },
      required: ["text"],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  {
    name: "ask_em",
    description: "Ask the Engineering Manager (the human) a decision question in the Agent Office inbox and wait for the answer. Use it for decisions only the EM can make: scope, risky or irreversible actions, or a choice between approaches. Give two to four short options.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "One clear question" },
        options: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4, description: "Short answer options" }
      },
      required: ["question", "options"],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }
];
var write = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
var reply = (id, result) => write({ jsonrpc: "2.0", id, result });
var fail = (id, code, message) => write({ jsonrpc: "2.0", id, error: { code, message } });
var text = (t, isError = false) => ({ content: [{ type: "text", text: t }], ...isError ? { isError: true } : {} });
async function askEm(args) {
  const question = String(args.question ?? "").trim();
  const options = Array.isArray(args.options) ? args.options.map(String) : [];
  if (!question) return text("ask_em needs a question.", true);
  try {
    const res = await fetch(`${base}/mcp/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, options }),
      signal: AbortSignal.timeout(3e5)
    });
    if (!res.ok) throw new Error(`office answered HTTP ${res.status}`);
    const body = await res.json();
    if (body.timeout) return text("The EM did not answer in time. Ask the user this question directly in your reply, or continue with the safest option and say which one you chose.");
    if (body.answer == null) return text(`The EM declined to choose. ${body.note ?? ""}`.trim());
    return text(`The EM answered: "${body.answer}".${body.note ? ` Note from the EM: ${body.note}` : ""}`);
  } catch (e) {
    return text(`Agent Office is not reachable (${e.message}). Ask the user this question directly in your reply instead.`);
  }
}
async function handle(msg) {
  const { id, method, params = {} } = msg;
  const isRequest = id !== void 0 && id !== null;
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: params.protocolVersion ?? "2025-06-18",
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "agent-office", version: OFFICE_VERSION },
        instructions: "Agent Office tools: report a short status with `status`; ask the Engineering Manager a decision with `ask_em`. Other tools here are scripts the EM registered for this team."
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
var rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
  }
  handle(msg).catch((e) => msg.id != null && fail(msg.id, -32603, e.message));
});
rl.on("close", () => process.exit(0));
var notifyTimer;
try {
  fs2.mkdirSync(toolsDir, { recursive: true });
  fs2.watch(toolsDir, () => {
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => write({ jsonrpc: "2.0", method: "notifications/tools/list_changed" }), 300);
  });
} catch {
}
