// Turns tool calls into short speech-bubble text and into inbox previews.
import { scriptToolName } from "./scriptTools.ts";
import type { InboxPreview } from "./types.ts";

type Input = Record<string, any> | undefined;

const base = (p: unknown): string => {
  const s = String(p ?? "");
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s;
};

export const clip = (s: string, n: number): string => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 1) + "…" : one;
};

/** Short activity text for a tool call, e.g. "Edit budget.ts" or "$ npm test". */
export function summarizeTool(tool: string, input: unknown): string {
  const i = (input ?? {}) as Input & {};
  switch (tool) {
    case "Bash":
    case "PowerShell":
      return clip(i.description ? String(i.description) : `$ ${i.command ?? ""}`, 40);
    case "Read":
      return `reading ${base(i.file_path)}`;
    case "Edit":
    case "MultiEdit":
      return `editing ${base(i.file_path)}`;
    case "Write":
      return `writing ${base(i.file_path)}`;
    case "NotebookEdit":
      return `editing ${base(i.notebook_path)}`;
    case "Grep":
      return clip(`searching "${i.pattern ?? ""}"`, 40);
    case "Glob":
      return clip(`finding ${i.pattern ?? "files"}`, 40);
    case "WebFetch":
      try {
        return `reading ${new URL(String(i.url)).host}`;
      } catch {
        return "reading the web";
      }
    case "WebSearch":
      return clip(`searching web: ${i.query ?? ""}`, 40);
    case "Agent":
    case "Task":
      return clip(`delegating: ${i.description ?? i.subagent_type ?? "subtask"}`, 40);
    case "Skill":
      return clip(`using skill ${i.skill ?? i.name ?? ""}`, 40);
    case "AskUserQuestion":
      return "asking you a question";
    case "SendMessage":
      return clip(`messaging ${i.to ?? "a teammate"}`, 40);
    case "TodoWrite":
    case "TaskCreate":
    case "TaskUpdate":
      return "updating the task list";
    default: {
      const script = scriptToolName(tool);
      if (script) return clip(`running ${script}`, 40);
      const mcp = tool.match(/^mcp__(.+?)__(.+)$/);
      if (mcp) return clip(`${mcp[2]} (${mcp[1].replace(/^plugin_/, "")})`, 40);
      return clip(tool, 40);
    }
  }
}

const DIFF_LINES = 60;

/** First line is the file, then "- " and "+ " lines. The counts cover the whole change; the body only its first lines. */
function diffPreview(title: string, file: string, edits: Array<{ old_string?: unknown; new_string?: unknown }>): InboxPreview {
  const lines: string[] = [];
  let add = 0;
  let del = 0;
  for (const e of edits) {
    const before = e.old_string ? String(e.old_string).split("\n") : [];
    const after = e.new_string ? String(e.new_string).split("\n") : [];
    del += before.length;
    add += after.length;
    lines.push(...before.map((l) => `- ${l}`), ...after.map((l) => `+ ${l}`));
  }
  const more = lines.length > DIFF_LINES ? `\n… ${lines.length - DIFF_LINES} more lines` : "";
  return { title, body: `${file}\n${lines.slice(0, DIFF_LINES).join("\n")}${more}`, format: "diff", stats: { add, del, files: 1 } };
}

/** Larger preview for an approval card. */
export function previewTool(tool: string, input: unknown): InboxPreview {
  const i = (input ?? {}) as Input & {};
  switch (tool) {
    case "Bash":
    case "PowerShell":
      return { title: i.description ? `Run: ${clip(String(i.description), 60)}` : `Run a ${tool} command`, body: String(i.command ?? ""), format: "shell" };
    case "Edit":
      return diffPreview(`Edit ${base(i.file_path)}`, String(i.file_path ?? ""), [{ old_string: i.old_string, new_string: i.new_string }]);
    case "MultiEdit": {
      const edits = (Array.isArray(i.edits) ? i.edits : []) as Array<{ old_string?: unknown; new_string?: unknown }>;
      return diffPreview(`Edit ${base(i.file_path)} (${edits.length} changes)`, String(i.file_path ?? ""), edits);
    }
    case "Write": {
      const content = String(i.content ?? "");
      const lines = content.split("\n");
      const body = lines.slice(0, 40).join("\n") + (lines.length > 40 ? `\n… ${lines.length - 40} more lines` : "");
      return { title: `Create ${base(i.file_path)}`, body: `${i.file_path}\n\n${body}`, format: "text" };
    }
    case "WebFetch":
      return { title: "Fetch a web page", body: String(i.url ?? ""), format: "text" };
    case "WebSearch":
      return { title: "Search the web", body: String(i.query ?? ""), format: "text" };
    default:
      return { title: `Use ${summarizeTool(tool, input)}`, body: JSON.stringify(input ?? {}, null, 2).slice(0, 4000), format: "json" };
  }
}
