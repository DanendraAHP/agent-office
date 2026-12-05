// The only place that reads raw Claude Code hook payloads. Everything downstream uses OfficeEvent,
// so a change in the hook schema is fixed here and covered by the recorded fixtures.
import type { OfficeEvent } from "./types.ts";

type Raw = Record<string, any>;

const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

// Also the old plugin name (claude-office) from before the rename.
const FLOOR_COMMAND = /^\s*\/(?:(?:agent|claude)-office:)?floor\s+(.+?)\s*$/s;

/** Normalize one raw hook body. Returns null for events the office ignores. */
export function normalizeHook(raw: Raw, now: number = Date.now()): OfficeEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const sessionId = str(raw.session_id);
  const event = str(raw.hook_event_name);
  if (!sessionId || !event) return null;
  const base = { ts: now, sessionId, cwd: str(raw.cwd) };
  const agentId = str(raw.agent_id) ?? null;
  const agentType = str(raw.agent_type) ?? null;

  switch (event) {
    case "UserPromptSubmit": {
      const prompt = String(raw.prompt ?? "");
      const rename = prompt.match(FLOOR_COMMAND);
      if (rename) return { ...base, kind: "floor_rename", name: rename[1].slice(0, 60) };
      return { ...base, kind: "prompt", prompt, isTaskNotification: prompt.trimStart().startsWith("<task-notification>"), transcript: str(raw.transcript_path) };
    }
    case "PreToolUse": {
      const tool = String(raw.tool_name ?? "unknown");
      const officeTool = officeToolName(tool);
      if (officeTool === "status") {
        const text = String(raw.tool_input?.text ?? raw.tool_input?.status ?? "").slice(0, 80);
        return { ...base, kind: "status", agentId, agentType, text };
      }
      return { ...base, kind: "tool_start", agentId, agentType, tool, toolUseId: str(raw.tool_use_id) ?? null, input: raw.tool_input };
    }
    case "PostToolUse":
    case "PostToolUseFailure": {
      const tool = String(raw.tool_name ?? "unknown");
      const ok = event === "PostToolUse";
      return {
        ...base,
        kind: "tool_end",
        agentId,
        agentType,
        tool,
        toolUseId: str(raw.tool_use_id) ?? null,
        input: raw.tool_input,
        response: raw.tool_response,
        ok,
        error: ok ? undefined : String(raw.error ?? "failed").slice(0, 300),
      };
    }
    case "SubagentStart":
      if (!agentId) return null;
      return { ...base, kind: "subagent_start", agentId, agentType: agentType ?? "subagent" };
    case "SubagentStop":
      if (!agentId) return null;
      return { ...base, kind: "subagent_stop", agentId, agentType: agentType ?? "subagent", lastMessage: str(raw.last_assistant_message) };
    case "Stop":
    case "StopFailure":
      return { ...base, kind: "stop", lastMessage: str(raw.last_assistant_message), failed: event === "StopFailure", transcript: str(raw.transcript_path) };
    case "Notification":
      return { ...base, kind: "notification", agentId, message: String(raw.message ?? ""), notificationType: str(raw.notification_type) };
    case "SessionEnd":
      return { ...base, kind: "session_end", reason: str(raw.reason) };
    case "TaskCreated":
    case "TaskCompleted":
      return {
        ...base,
        kind: "task",
        agentId,
        phase: event === "TaskCreated" ? "created" : "completed",
        subject: String(raw.task_subject ?? raw.subject ?? raw.task?.subject ?? "task"),
      };
    case "TeammateIdle":
      return { ...base, kind: "teammate_idle", agentId, agentType };
    default:
      return null;
  }
}

/** "status" / "ask_em" when the tool is one of Agent Office's own MCP tools. */
export function officeToolName(tool: string): string | null {
  const m = tool.match(/^mcp__plugin_(?:agent|claude)-office_office__(\w+)$/) ?? tool.match(/^mcp__(?:agent|claude)-office__(\w+)$/);
  return m ? m[1] : null;
}

/** Strip the plugin namespace: "agent-office:be-engineer" → "be-engineer"; built-ins are lower-cased. */
export function roleFromAgentType(agentType: string | null | undefined): string {
  if (!agentType) return "tech-lead";
  const parts = agentType.split(":");
  const last = parts[parts.length - 1];
  return last.toLowerCase();
}
