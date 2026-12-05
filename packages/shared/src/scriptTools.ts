// Script tools: commands the EM registers in the office, offered to agents as tools of the office MCP server.
// Pure (no Node imports): used by the server (test runs), the MCP server (real runs) and the web UI.

export type ScriptRisk = "allow" | "ask" | "deny";

export interface ScriptTool {
  /** Tool name agents see; lowercase letters, digits and dashes. */
  name: string;
  description: string;
  /** Command template. `{name}` placeholders become tool arguments. Runs without a shell. */
  command: string;
  /** Working folder; empty means the session's project folder. */
  cwd?: string;
  /** What the arguments mean, shown to agents. */
  argsHint?: string;
  /** allow: runs without asking · ask: lands in the inbox · deny: listed, but agents are refused. */
  risk: ScriptRisk;
}

export const OFFICE_MCP_PREFIX = "mcp__plugin_agent-office_office__";
/** The same tools under the plugin's name before the rename (claude-office). */
export const LEGACY_OFFICE_MCP_PREFIX = "mcp__plugin_claude-office_office__";

/** A tool name saved before the rename, under the current plugin name. */
export const upgradeToolName = (tool: string) => (tool.startsWith(LEGACY_OFFICE_MCP_PREFIX) ? OFFICE_MCP_PREFIX + tool.slice(LEGACY_OFFICE_MCP_PREFIX.length) : tool);
/** The office's own tools; script tools may not use these names. */
export const RESERVED_TOOL_NAMES = ["status", "ask_em"];
export const SCRIPT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PLACEHOLDER_RE = /\{([a-z][a-z0-9_]{0,30})\}/g;
/** Characters an argument may not contain: without a shell they are harmless, but cmd.exe and friends would read them. */
const UNSAFE_ARG = /[&|<>^"`;$%\n\r]/;

export const scriptToolId = (name: string) => `${OFFICE_MCP_PREFIX}${name}`;

/** The script tool behind a full tool name, if it is one. */
export function scriptToolName(tool: string): string | null {
  const full = upgradeToolName(tool);
  if (!full.startsWith(OFFICE_MCP_PREFIX)) return null;
  const name = full.slice(OFFICE_MCP_PREFIX.length);
  return RESERVED_TOOL_NAMES.includes(name) ? null : name;
}

export function validateScriptTool(t: ScriptTool): string[] {
  const e: string[] = [];
  if (!SCRIPT_NAME_RE.test(t.name ?? "")) e.push("Name: lowercase letters, digits and dashes, up to 40 characters");
  else if (RESERVED_TOOL_NAMES.includes(t.name)) e.push(`"${t.name}" is one of the office's own tools; pick another name`);
  if (!t.description?.trim()) e.push("Description: say what it does, so agents know when to use it");
  if (!t.command?.trim()) e.push("Command is required");
  else {
    const tok = tokenize(t.command);
    if ("error" in tok) e.push(tok.error);
    else if (!tok.tokens.length || /\{/.test(tok.tokens[0])) e.push("Command must start with a program, not a placeholder");
  }
  if (!["allow", "ask", "deny"].includes(t.risk)) e.push("Risk must be allow, ask or deny");
  return e;
}

/** The `{name}` placeholders in a command, in order. */
export function placeholders(command: string): string[] {
  return [...new Set([...command.matchAll(PLACEHOLDER_RE)].map((m) => m[1]))];
}

/** Split a command line into words, keeping quoted parts together. */
export function tokenize(command: string): { tokens: string[] } | { error: string } {
  const tokens: string[] = [];
  let cur = "";
  let quote: '"' | "'" | null = null;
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

/**
 * Build the argument list for a run. A word that is exactly `{x}` expands to the value's words
 * ("a.sql b.sql" becomes two arguments); a placeholder inside a word takes one value with no spaces.
 * Without placeholders, `args` is appended. No shell ever sees the result.
 */
export function buildArgv(command: string, values: Record<string, unknown>): { argv: string[] } | { error: string } {
  const tok = tokenize(command);
  if ("error" in tok) return tok;
  const names = placeholders(command);
  const read = (k: string) => String(values[k] ?? "").trim();
  for (const k of names.length ? names : ["args"]) {
    const v = read(k);
    if (UNSAFE_ARG.test(v)) return { error: `"${k}" contains a character that isn't allowed in arguments (& | < > ^ " \` ; $ % or a line break)` };
  }
  const argv: string[] = [];
  for (const word of tok.tokens) {
    const whole = /^\{([a-z][a-z0-9_]{0,30})\}$/.exec(word);
    if (whole) {
      argv.push(...read(whole[1]).split(/\s+/).filter(Boolean));
      continue;
    }
    let bad: string | null = null;
    const replaced = word.replace(PLACEHOLDER_RE, (_, k: string) => {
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

/** JSON Schema for the tool's arguments, as agents see it. */
export function inputSchema(t: ScriptTool): Record<string, unknown> {
  const names = placeholders(t.command);
  if (!names.length) {
    return {
      type: "object",
      properties: { args: { type: "string", description: t.argsHint || "Extra arguments, separated by spaces" } },
      additionalProperties: false,
    };
  }
  return {
    type: "object",
    properties: Object.fromEntries(names.map((n) => [n, { type: "string", description: t.argsHint ? `${n}: ${t.argsHint}` : n }])),
    required: names,
    additionalProperties: false,
  };
}

/** What an agent sees in the tool list. */
export function toolDescription(t: ScriptTool): string {
  return `${t.description.trim()}\nRuns: ${t.command}${t.argsHint ? `\nArguments: ${t.argsHint}` : ""}`;
}

/** The command a run would execute, for an approval card. */
export function previewScript(t: ScriptTool, values: Record<string, unknown>): string {
  const built = buildArgv(t.command, values);
  if ("error" in built) return `${t.command}\n(${built.error})`;
  return built.argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ");
}
