import { afterEach, describe, expect, it, vi } from "vitest";
import type { OfficeEvent } from "@claude-office/shared";
import { Broker, permissionReply } from "../src/broker.ts";

const raw = {
  session_id: "s1",
  hook_event_name: "PermissionRequest",
  tool_name: "Bash",
  tool_input: { command: "npm test", description: "Run the tests" },
  permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test:*" }], behavior: "allow", destination: "localSettings" }],
};

function setup(over: { timeoutSec?: number; emAway?: boolean } = {}) {
  const events: OfficeEvent[] = [];
  const broker = new Broker({ emit: (e) => events.push(e), timeoutSec: () => over.timeoutSec ?? 60, emAway: () => over.emAway ?? false });
  return { broker, events };
}

afterEach(() => vi.useRealTimers());

describe("Broker", () => {
  it("opens a card and allows it", async () => {
    const { broker, events } = setup();
    const { id, reply } = broker.permission(raw);
    expect(events[0]).toMatchObject({ kind: "inbox_open", item: { toolName: "Bash", preview: { title: "Run: Run the tests", body: "npm test" } } });
    expect(broker.decide(id!, { action: "allow" })).toBe(true);
    await expect(reply).resolves.toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
    expect(events[1]).toMatchObject({ kind: "inbox_close", outcome: "allowed" });
    expect(broker.decide(id!, { action: "allow" })).toBe(false);
  });

  it("denies with the EM's note", async () => {
    const { broker } = setup();
    const { id, reply } = broker.permission(raw);
    broker.decide(id!, { action: "deny", message: "Use pnpm instead." });
    await expect(reply).resolves.toMatchObject({ hookSpecificOutput: { decision: { behavior: "deny", message: "Use pnpm instead." } } });
  });

  it("'always allow' passes Claude Code's own suggestion back", () => {
    const out = permissionReply({ action: "allow_always" }, raw) as any;
    expect(out.hookSpecificOutput.decision.updatedPermissions).toEqual(raw.permission_suggestions);
  });

  it("hands the decision back to the terminal on timeout", async () => {
    vi.useFakeTimers();
    const { broker, events } = setup({ timeoutSec: 30 });
    const { reply } = broker.permission(raw);
    vi.advanceTimersByTime(30_000);
    await expect(reply).resolves.toBeNull();
    expect(events.at(-1)).toMatchObject({ kind: "inbox_close", outcome: "timeout" });
  });

  it("does not hold anything while the EM is away, and auto-approves the office's own tools", async () => {
    const away = setup({ emAway: true });
    expect(away.broker.permission(raw).id).toBeNull();
    await expect(away.broker.permission(raw).reply).resolves.toBeNull();

    const { broker, events } = setup();
    const r = broker.permission({ ...raw, tool_name: "mcp__plugin_claude-office_office__ask_em" });
    await expect(r.reply).resolves.toMatchObject({ hookSpecificOutput: { decision: { behavior: "allow" } } });
    expect(events).toHaveLength(0);
  });

  it("answers questions with the chosen option", async () => {
    const { broker } = setup();
    const { id, reply } = broker.question({ sessionId: "s1", agentId: "a1", question: "Ship it?", options: ["Yes", "No"] });
    expect(broker.decide(id, { action: "answer", answer: "Yes" })).toBe(true);
    await expect(reply).resolves.toEqual({ answer: "Yes", note: null });
  });
});
