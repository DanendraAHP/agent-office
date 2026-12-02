import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);

// packages/mcp/src/index.ts
import readline from "node:readline";

// packages/shared/src/constants.ts
var OFFICE_PORT = 47821;
var OFFICE_VERSION = "0.1.0";

// packages/mcp/src/index.ts
var port = Number(process.env.CLAUDE_OFFICE_PORT ?? OFFICE_PORT);
var base = `http://127.0.0.1:${port}`;
var TOOLS = [
  {
    name: "status",
    description: 'Show a short status (six words or fewer) above your character in Claude Office, for example "writing migration + rollback". Call it when you start a distinct step. It never blocks.',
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
    description: "Ask the Engineering Manager (the human) a decision question in the Claude Office inbox and wait for the answer. Use it for decisions only the EM can make: scope, risky or irreversible actions, or a choice between approaches. Give two to four short options.",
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
    return text(`Claude Office is not reachable (${e.message}). Ask the user this question directly in your reply instead.`);
  }
}
async function handle(msg) {
  const { id, method, params = {} } = msg;
  const isRequest = id !== void 0 && id !== null;
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: params.protocolVersion ?? "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "claude-office", version: OFFICE_VERSION },
        instructions: "Claude Office tools: report a short status with `status`; ask the Engineering Manager a decision with `ask_em`."
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools: TOOLS });
    case "tools/call": {
      const name = params.name;
      if (name === "status") return reply(id, text("ok"));
      if (name === "ask_em") return reply(id, await askEm(params.arguments ?? {}));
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
