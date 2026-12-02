// Approval broker: holds PermissionRequest hooks (and ask_em questions) open until the EM decides in the
// office, then answers the hook. If nobody decides in time, it answers with no decision, so Claude Code
// shows its normal terminal prompt instead.
import crypto from "node:crypto";
import { agentKey, clip, officeToolName, previewScript, previewTool, scriptToolName, type InboxItem, type InboxOutcome, type InboxPreview, type OfficeEvent, type ScriptTool } from "@claude-office/shared";

export type Decision =
  | { action: "allow" }
  | { action: "allow_always" }
  | { action: "deny"; message?: string }
  | { action: "answer"; answer: string; note?: string };

/** What the HTTP handler should send back. `null` means "no decision" (HTTP 204). */
export type HookReply = Record<string, unknown> | null;

interface Pending {
  item: InboxItem;
  resolve: (reply: HookReply) => void;
  toReply: (d: Decision) => HookReply;
  timer: NodeJS.Timeout;
}

export interface BrokerOptions {
  emit: (ev: OfficeEvent) => void;
  timeoutSec: () => number;
  emAway: () => boolean;
  /** The EM's script tool of that name, to apply its risk level. */
  scriptTool?: (name: string) => ScriptTool | undefined;
  now?: () => number;
}

export class Broker {
  private pending = new Map<string, Pending>();
  constructor(private opts: BrokerOptions) {}

  private now() {
    return this.opts.now?.() ?? Date.now();
  }

  get size() {
    return this.pending.size;
  }

  /** Handle a raw PermissionRequest body. Resolves when decided, timed out or aborted. */
  permission(raw: Record<string, any>): { id: string | null; reply: Promise<HookReply> } {
    const tool = String(raw.tool_name ?? "unknown");
    // The office's own MCP tools are harmless: approve them so an ask_em question doesn't need two clicks.
    const office = officeToolName(tool);
    if (office === "status" || office === "ask_em") return { id: null, reply: Promise.resolve(permissionReply({ action: "allow" }, raw)) };
    // Script tools carry the EM's decision: Allowed runs, Never is refused, Ask me lands in the inbox.
    const scriptName = scriptToolName(tool);
    const script = scriptName ? this.opts.scriptTool?.(scriptName) : undefined;
    if (script?.risk === "allow") return { id: null, reply: Promise.resolve(permissionReply({ action: "allow" }, raw)) };
    if (script?.risk === "deny") return { id: null, reply: Promise.resolve(permissionReply({ action: "deny", message: `The EM turned the ${script.name} tool off in Claude Workspace.` }, raw)) };
    if (this.opts.emAway()) return { id: null, reply: Promise.resolve(null) };

    const sessionId = String(raw.session_id ?? "unknown");
    const agentId = typeof raw.agent_id === "string" ? raw.agent_id : null;
    const created = this.now();
    const item: InboxItem = {
      id: crypto.randomUUID(),
      kind: "permission",
      sessionId,
      agentKey: agentKey(sessionId, agentId),
      toolName: tool,
      toolInput: raw.tool_input,
      preview: script ? scriptPreview(script, raw.tool_input) : previewTool(tool, raw.tool_input),
      suggestions: Array.isArray(raw.permission_suggestions) ? raw.permission_suggestions : undefined,
      createdAt: created,
      expiresAt: created + this.opts.timeoutSec() * 1000,
    };
    return { id: item.id, reply: this.hold(item, (d) => permissionReply(d, raw)) };
  }

  /** An ask_em question from the office MCP server. Resolves to the answer, or null on timeout. */
  question(input: { sessionId: string; agentId: string | null; question: string; options: string[] }): { id: string; reply: Promise<HookReply> } {
    const created = this.now();
    const item: InboxItem = {
      id: crypto.randomUUID(),
      kind: "question",
      sessionId: input.sessionId,
      agentKey: agentKey(input.sessionId, input.agentId),
      preview: { title: clip(input.question, 80), body: input.question, format: "text" },
      question: input.question,
      options: input.options,
      createdAt: created,
      expiresAt: created + this.opts.timeoutSec() * 1000,
    };
    return {
      id: item.id,
      reply: this.hold(item, (d) => {
        if (d.action === "answer") return { answer: d.answer, note: d.note ?? null };
        if (d.action === "deny") return { answer: null, note: d.message ?? "The EM declined to answer." };
        return { answer: "Approved", note: null };
      }),
    };
  }

  private hold(item: InboxItem, toReply: (d: Decision) => HookReply): Promise<HookReply> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.finish(item.id, "timeout", null), Math.max(0, item.expiresAt - this.now()));
      this.pending.set(item.id, { item, resolve, toReply, timer });
      this.opts.emit({ kind: "inbox_open", ts: this.now(), item });
    });
  }

  /** Apply the EM's decision. Returns false when the card is gone (already decided, timed out or aborted). */
  decide(id: string, decision: Decision): boolean {
    const p = this.pending.get(id);
    if (!p) return false;
    if (p.item.kind === "permission" && decision.action === "answer") return false;
    const outcome: InboxOutcome =
      decision.action === "deny" ? "denied" : decision.action === "answer" ? "answered" : p.item.kind === "question" ? "answered" : "allowed";
    this.finish(id, outcome, p.toReply(decision));
    return true;
  }

  /** Hand a card back to the terminal right away. */
  pass(id: string): boolean {
    if (!this.pending.has(id)) return false;
    this.finish(id, "passed", null);
    return true;
  }

  /** The hook connection closed before a decision (session interrupted or closed). */
  abort(id: string) {
    if (this.pending.has(id)) this.finish(id, "aborted", null);
  }

  /** Hand every open card back to the terminal (used when the EM steps away, and on shutdown). */
  passAll() {
    for (const id of [...this.pending.keys()]) this.finish(id, "passed", null);
  }

  private finish(id: string, outcome: InboxOutcome, reply: HookReply) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
    this.opts.emit({ kind: "inbox_close", ts: this.now(), id, outcome });
    p.resolve(reply);
  }
}

/** Build the PermissionRequest hook output Claude Code expects. */
export function permissionReply(d: Decision, raw: Record<string, any>): HookReply {
  const out = (decision: Record<string, unknown>) => ({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision } });
  if (d.action === "deny") return out({ behavior: "deny", message: d.message?.trim() || "The Engineering Manager denied this in Claude Office." });
  if (d.action === "allow_always") {
    const suggestions = Array.isArray(raw.permission_suggestions) && raw.permission_suggestions.length ? raw.permission_suggestions : null;
    const updatedPermissions = suggestions ?? [
      { type: "addRules", rules: [{ toolName: String(raw.tool_name) }], behavior: "allow", destination: "session" },
    ];
    return out({ behavior: "allow", updatedPermissions });
  }
  return out({ behavior: "allow" });
}

function scriptPreview(t: ScriptTool, input: unknown): InboxPreview {
  return { title: `Run ${t.name}: ${clip(t.description, 60)}`, body: previewScript(t, (input ?? {}) as Record<string, unknown>), format: "shell" };
}
