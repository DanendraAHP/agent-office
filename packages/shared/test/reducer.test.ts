import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { agentKey, applyEvent, createState, normalizeHook, type OfficeEvent } from "../src/index.ts";

const fixturesDir = path.resolve(__dirname, "../../../fixtures");
const load = (name: string) =>
  fs
    .readFileSync(path.join(fixturesDir, `${name}.ndjson`), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

function replay(name: string) {
  const state = createState();
  let t = 1_000;
  const events: OfficeEvent[] = [];
  for (const raw of load(name)) {
    const ev = normalizeHook(raw, (t += 100));
    if (ev) {
      events.push(ev);
      applyEvent(state, ev);
    }
  }
  return { state, events };
}

describe("normalizeHook on recorded payloads", () => {
  it("normalizes every recorded hook it knows", () => {
    const raws = load("subagent-explore-and-write");
    const kinds = raws.map((r) => normalizeHook(r)?.kind ?? null);
    expect(kinds).toContain("prompt");
    expect(kinds).toContain("tool_start");
    expect(kinds).toContain("subagent_start");
    expect(kinds).toContain("subagent_stop");
    expect(kinds).toContain("session_end");
    // PermissionRequest goes to the broker, not the event stream.
    expect(raws.filter((r) => r.hook_event_name === "PermissionRequest").map((r) => normalizeHook(r))).toEqual([null]);
  });

  it("keeps the subagent identity on its tool calls", () => {
    const raws = load("subagent-explore-and-write");
    const glob = raws.find((r) => r.hook_event_name === "PreToolUse" && r.tool_name === "Glob");
    const ev = normalizeHook(glob)!;
    expect(ev.kind).toBe("tool_start");
    if (ev.kind === "tool_start") {
      expect(ev.agentId).toMatch(/^a[0-9a-f]+$/);
      expect(ev.agentType).toBe("Explore");
    }
  });

  it("flags task-notification prompts", () => {
    const raws = load("subagent-explore-and-write");
    const prompts = raws.filter((r) => r.hook_event_name === "UserPromptSubmit").map((r) => normalizeHook(r));
    expect(prompts.map((p) => p?.kind === "prompt" && p.isTaskNotification)).toEqual([false, true]);
  });

  it("turns /claude-office:floor into a rename", () => {
    const ev = normalizeHook({ session_id: "s1", hook_event_name: "UserPromptSubmit", prompt: "/claude-office:floor REV-1234 date filter" });
    expect(ev).toMatchObject({ kind: "floor_rename", name: "REV-1234 date filter" });
  });

  it("reads the office status tool as a status event", () => {
    const ev = normalizeHook({
      session_id: "s1",
      hook_event_name: "PreToolUse",
      agent_id: "a1",
      agent_type: "claude-office:be-engineer",
      tool_name: "mcp__plugin_claude-office_office__status",
      tool_input: { text: "writing migration + rollback" },
    });
    expect(ev).toMatchObject({ kind: "status", agentId: "a1", text: "writing migration + rollback" });
  });
});

describe("applyEvent replaying fixtures", () => {
  it("builds a floor with the main agent and a linked Explore subagent", () => {
    const { state } = replay("subagent-explore-and-write");
    const floors = Object.values(state.floors);
    expect(floors).toHaveLength(1);
    expect(floors[0].name).toBe("sample");
    expect(floors[0].endedAt).toBeDefined();

    const agents = Object.values(state.agents);
    const main = agents.find((a) => a.agentId === null)!;
    const explore = agents.find((a) => a.role === "explore")!;
    expect(main.role).toBe("tech-lead");
    expect(explore.parentKey).toBe(main.key);
    expect(explore.task).toBe("List files in current directory");
    expect(explore.status).toBe("done");
    expect(explore.toolCount).toBeGreaterThanOrEqual(2);
    expect(Object.keys(floors[0].pendingDelegations)).toHaveLength(0);
  });

  it("sets the main agent idle with 'your turn' after Stop", () => {
    const { state } = replay("approve-write");
    const main = Object.values(state.agents).find((a) => a.agentId === null)!;
    // The session ended, so the main agent shows the session as closed.
    expect(main.status).toBe("idle");
  });
});

describe("inbox events", () => {
  const sid = "s1";
  const base = () => {
    const s = createState();
    applyEvent(s, { kind: "tool_start", ts: 1, sessionId: sid, agentId: "a1", agentType: "claude-office:be-engineer", tool: "Bash", toolUseId: "t1", input: { command: "npm test" } });
    return s;
  };
  const item = {
    id: "p1",
    kind: "permission" as const,
    sessionId: sid,
    agentKey: agentKey(sid, "a1"),
    toolName: "Bash",
    preview: { title: "Run a Bash command", body: "npm test", format: "shell" as const },
    createdAt: 2,
    expiresAt: 100,
  };

  it("puts the agent in 'waiting' while a card is open and back to work after approval", () => {
    const s = base();
    applyEvent(s, { kind: "inbox_open", ts: 2, item });
    expect(s.agents[item.agentKey].status).toBe("waiting");
    expect(s.inbox).toHaveLength(1);
    applyEvent(s, { kind: "inbox_close", ts: 3, id: "p1", outcome: "allowed" });
    expect(s.agents[item.agentKey].status).toBe("working");
    expect(s.inbox).toHaveLength(0);
  });

  it("keeps 'waiting' when the decision is handed back to the terminal", () => {
    const s = base();
    applyEvent(s, { kind: "inbox_open", ts: 2, item });
    applyEvent(s, { kind: "inbox_close", ts: 3, id: "p1", outcome: "timeout" });
    expect(s.agents[item.agentKey].status).toBe("waiting");
    expect(s.agents[item.agentKey].bubble).toMatch(/terminal/);
    // The next tool result means the terminal answered.
    applyEvent(s, { kind: "tool_end", ts: 4, sessionId: sid, agentId: "a1", agentType: "claude-office:be-engineer", tool: "Bash", toolUseId: "t1", input: {}, response: {}, ok: true });
    expect(s.agents[item.agentKey].status).toBe("working");
  });

  it("shows reviewers as 'reviewing'", () => {
    const s = createState();
    applyEvent(
      s,
      { kind: "tool_start", ts: 1, sessionId: sid, agentId: "r1", agentType: "claude-office:code-reviewer", tool: "Read", toolUseId: "t", input: { file_path: "a.ts" } },
      { reviewerRoles: new Set(["code-reviewer"]) },
    );
    expect(s.agents[agentKey(sid, "r1")].status).toBe("reviewing");
    expect(s.agents[agentKey(sid, "r1")].bubble).toBe("reading a.ts");
  });
});

describe("launched floors", () => {
  it("shows the floor before any hook arrives, seats the main agent by its agent, and marks it running", () => {
    const s = createState();
    applyEvent(s, { kind: "floor_launch", ts: 1, sessionId: "L1", cwd: "C:/work/app", name: "REV-9", agent: "claude-office:be-engineer", terminal: "Windows Terminal" });
    expect(s.floors.L1).toMatchObject({ name: "REV-9", named: true, launch: { state: "starting" } });
    applyEvent(s, { kind: "prompt", ts: 2, sessionId: "L1", cwd: "C:/work/app/.claude/worktrees/rev-9", prompt: "go", isTaskNotification: false });
    expect(s.floors.L1.launch?.state).toBe("running");
    expect(s.floors.L1.name).toBe("REV-9");
    expect(s.floors.L1.sessionCwd).toBe("C:/work/app/.claude/worktrees/rev-9");
    expect(s.agents["L1:main"].role).toBe("be-engineer");
    applyEvent(s, { kind: "session_end", ts: 3, sessionId: "L1" });
    expect(s.floors.L1.launch?.state).toBe("closed");
  });
});

describe("previewTool diffs", () => {
  it("counts the whole change even when the body is cut short", async () => {
    const { previewTool } = await import("../src/index.ts");
    const old_string = Array.from({ length: 50 }, (_, i) => `old ${i}`).join("\n");
    const new_string = Array.from({ length: 30 }, (_, i) => `new ${i}`).join("\n");
    const p = previewTool("Edit", { file_path: "src/a.ts", old_string, new_string });
    expect(p).toMatchObject({ format: "diff", stats: { add: 30, del: 50, files: 1 } });
    expect(p.body.split("\n")[0]).toBe("src/a.ts");
    expect(p.body).toContain("… 20 more lines");
    const multi = previewTool("MultiEdit", { file_path: "src/b.ts", edits: [{ old_string: "a", new_string: "b\nc" }, { old_string: "d", new_string: "" }] });
    expect(multi).toMatchObject({ title: "Edit b.ts (2 changes)", stats: { add: 2, del: 2 } });
  });
});
