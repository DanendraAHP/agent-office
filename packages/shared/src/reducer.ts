// Pure state machine: OfficeEvent → OfficeState. The server owns one state and applies every event here.
import { roleFromAgentType } from "./normalize.ts";
import { clip, summarizeTool } from "./summarize.ts";
import type { AgentInstance, Floor, OfficeEvent, OfficeState } from "./types.ts";

export interface ReduceContext {
  /** Roles whose activity shows as "reviewing" (yellow) instead of "working". */
  reviewerRoles?: ReadonlySet<string>;
}

const MAX_DONE_PER_FLOOR = 40;
const MAX_FLOORS = 30;
const DELEGATION_TOOLS = new Set(["Agent", "Task"]);

export function createState(): OfficeState {
  return { floors: {}, agents: {}, inbox: [], seq: 0 };
}

export const agentKey = (sessionId: string, agentId: string | null) => `${sessionId}:${agentId ?? "main"}`;

const baseName = (p: string) => {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
};

/** Apply one event to the state, in place. Returns the same state object for convenience. */
export function applyEvent(state: OfficeState, ev: OfficeEvent, ctx: ReduceContext = {}): OfficeState {
  state.seq += 1;
  const busy = (role: string) => (ctx.reviewerRoles?.has(role) ? "reviewing" : "working");

  if (ev.kind === "inbox_open") {
    state.inbox = state.inbox.filter((i) => i.id !== ev.item.id).concat(ev.item);
    const a = state.agents[ev.item.agentKey];
    if (a) {
      a.status = "waiting";
      a.bubble = ev.item.kind === "question" ? clip(`asks: ${ev.item.question ?? ""}`, 40) : clip(`needs OK: ${ev.item.preview.title}`, 40);
      a.updatedAt = ev.ts;
    }
    return state;
  }
  if (ev.kind === "inbox_close") {
    const item = state.inbox.find((i) => i.id === ev.id);
    state.inbox = state.inbox.filter((i) => i.id !== ev.id);
    const a = item && state.agents[item.agentKey];
    if (a && !state.inbox.some((i) => i.agentKey === a.key)) {
      if (ev.outcome === "timeout" || ev.outcome === "passed") {
        a.bubble = "waiting on you in the terminal";
      } else {
        a.status = busy(a.role);
        if (ev.outcome === "denied") a.bubble = "denied, rethinking";
        else if (ev.outcome === "answered") a.bubble = "got your answer";
        else if (ev.outcome === "allowed") a.bubble = "approved, continuing";
      }
      a.updatedAt = ev.ts;
    }
    return state;
  }

  if (ev.kind === "floor_launch") {
    const f = ensureFloor(state, ev.sessionId, ev.cwd, ev.ts);
    f.name = ev.name;
    f.named = true;
    f.cwd = ev.cwd;
    f.endedAt = undefined;
    f.updatedAt = ev.ts;
    f.launch = { state: "starting", agent: ev.agent, terminal: ev.terminal, at: ev.ts, task: ev.task };
    if (ev.task) f.lastPrompt = clip(ev.task, 140);
    // Until the first hook arrives the lead waits at their desk.
    const main = ensureAgent(state, ev.sessionId, null, null, ev.ts);
    main.role = mainRole(f);
    main.status = "idle";
    main.bubble = ev.resume ? "reopening in the terminal" : "starting in the terminal";
    main.endedAt = undefined;
    main.updatedAt = ev.ts;
    return state;
  }
  if (ev.kind === "floor_launch_status") {
    const f = state.floors[ev.sessionId];
    if (!f?.launch) return state;
    f.launch = { ...f.launch, state: ev.state, error: ev.error, pid: ev.pid ?? f.launch.pid };
    f.updatedAt = ev.ts;
    if (ev.state === "closed" && !f.endedAt) f.endedAt = ev.ts;
    if (ev.state === "running") f.endedAt = undefined;
    return state;
  }

  const floor = ensureFloor(state, ev.sessionId, ev.cwd, ev.ts);
  floor.updatedAt = ev.ts;
  // The first hook from a launched session proves it is running.
  if (floor.launch && floor.launch.state === "starting") floor.launch.state = "running";
  if (!floor.sessionCwd && ev.cwd && !("agentId" in ev && ev.agentId)) floor.sessionCwd = ev.cwd;
  if ((ev.kind === "prompt" || ev.kind === "stop") && ev.transcript) floor.transcriptPath = ev.transcript;

  switch (ev.kind) {
    case "prompt": {
      const main = ensureAgent(state, ev.sessionId, null, null, ev.ts);
      main.status = busy(main.role);
      main.endedAt = undefined;
      floor.endedAt = undefined;
      if (ev.isTaskNotification) {
        main.bubble = "reviewing a teammate's result";
      } else {
        floor.lastPrompt = clip(ev.prompt, 140);
        main.bubble = "reading your request";
        main.reported = undefined;
      }
      main.updatedAt = ev.ts;
      break;
    }
    case "tool_start": {
      const a = ensureAgent(state, ev.sessionId, ev.agentId, ev.agentType, ev.ts);
      if (a.status !== "waiting") a.status = busy(a.role);
      a.bubble = summarizeTool(ev.tool, ev.input);
      a.toolCount += 1;
      a.updatedAt = ev.ts;
      if (DELEGATION_TOOLS.has(ev.tool) && ev.toolUseId) {
        const input = (ev.input ?? {}) as Record<string, unknown>;
        floor.pendingDelegations[ev.toolUseId] = {
          parentKey: a.key,
          subagentType: String(input.subagent_type ?? "general-purpose"),
          description: String(input.description ?? ""),
        };
      }
      break;
    }
    case "tool_end": {
      const a = ensureAgent(state, ev.sessionId, ev.agentId, ev.agentType, ev.ts);
      a.updatedAt = ev.ts;
      if (!ev.ok) {
        a.errorAt = ev.ts;
        a.bubble = clip(`failed: ${summarizeTool(ev.tool, ev.input)}`, 40);
      }
      if (a.status === "waiting" && !state.inbox.some((i) => i.agentKey === a.key)) a.status = busy(a.role);
      if (DELEGATION_TOOLS.has(ev.tool)) {
        const pending = ev.toolUseId ? floor.pendingDelegations[ev.toolUseId] : undefined;
        const childId = (ev.response as Record<string, unknown> | undefined)?.agentId;
        if (typeof childId === "string") {
          const input = (ev.input ?? {}) as Record<string, unknown>;
          const child = ensureAgent(state, ev.sessionId, childId, String(input.subagent_type ?? pending?.subagentType ?? "general-purpose"), ev.ts);
          child.parentKey = a.key;
          child.task = child.task ?? (String(input.description ?? "") || undefined);
        }
        if (ev.toolUseId) delete floor.pendingDelegations[ev.toolUseId];
      }
      break;
    }
    case "subagent_start": {
      const a = ensureAgent(state, ev.sessionId, ev.agentId, ev.agentType, ev.ts);
      a.status = busy(a.role);
      a.endedAt = undefined;
      // Link to the Agent call that asked for this type (first-in, first-out); PostToolUse(Agent) confirms it later.
      const role = roleFromAgentType(ev.agentType);
      const match = Object.entries(floor.pendingDelegations).find(([, p]) => roleFromAgentType(p.subagentType) === role);
      if (match) {
        const [toolUseId, p] = match;
        a.parentKey = a.parentKey ?? p.parentKey;
        a.task = a.task ?? (p.description || undefined);
        delete floor.pendingDelegations[toolUseId];
      }
      if (!a.parentKey) a.parentKey = agentKey(ev.sessionId, null);
      a.bubble = a.task ? clip(a.task, 40) : "getting started";
      a.updatedAt = ev.ts;
      break;
    }
    case "subagent_stop": {
      const a = ensureAgent(state, ev.sessionId, ev.agentId, ev.agentType, ev.ts);
      a.status = "done";
      a.endedAt = ev.ts;
      a.bubble = "done";
      a.updatedAt = ev.ts;
      pruneDone(state, ev.sessionId);
      break;
    }
    case "stop": {
      const main = ensureAgent(state, ev.sessionId, null, null, ev.ts);
      main.status = "idle";
      main.bubble = ev.failed ? "stopped with an error" : "your turn";
      main.updatedAt = ev.ts;
      break;
    }
    case "notification": {
      const a = ensureAgent(state, ev.sessionId, ev.agentId, null, ev.ts);
      if (ev.notificationType === "idle_prompt") {
        a.status = "idle";
        a.bubble = "waiting for your reply";
      } else if (ev.notificationType === "permission_prompt" || /permission/i.test(ev.message)) {
        if (!state.inbox.some((i) => i.agentKey === a.key)) {
          a.status = "waiting";
          a.bubble = "needs you in the terminal";
        }
      }
      a.updatedAt = ev.ts;
      break;
    }
    case "session_end": {
      floor.endedAt = ev.ts;
      if (floor.launch) floor.launch.state = "closed";
      for (const a of Object.values(state.agents)) {
        if (a.sessionId === ev.sessionId && a.status !== "done") {
          a.status = a.agentId === null ? "idle" : "done";
          a.endedAt = ev.ts;
          a.bubble = a.agentId === null ? "session closed" : "done";
        }
      }
      state.inbox = state.inbox.filter((i) => i.sessionId !== ev.sessionId);
      pruneFloors(state);
      break;
    }
    case "task": {
      const a = ensureAgent(state, ev.sessionId, ev.agentId, null, ev.ts);
      a.bubble = clip(`${ev.phase === "created" ? "new task" : "finished"}: ${ev.subject}`, 40);
      a.updatedAt = ev.ts;
      break;
    }
    case "teammate_idle": {
      const a = ensureAgent(state, ev.sessionId, ev.agentId, ev.agentType, ev.ts);
      a.status = "idle";
      a.bubble = "idle";
      a.updatedAt = ev.ts;
      break;
    }
    case "status": {
      const a = ensureAgent(state, ev.sessionId, ev.agentId, ev.agentType, ev.ts);
      a.reported = ev.text;
      a.bubble = ev.text;
      if (a.status !== "waiting") a.status = busy(a.role);
      a.updatedAt = ev.ts;
      break;
    }
    case "floor_rename": {
      floor.name = ev.name;
      floor.named = true;
      break;
    }
  }
  return state;
}

function ensureFloor(state: OfficeState, sessionId: string, cwd: string | undefined, ts: number): Floor {
  let f = state.floors[sessionId];
  if (!f) {
    f = {
      sessionId,
      name: cwd ? baseName(cwd) : `session ${sessionId.slice(0, 8)}`,
      named: false,
      cwd: cwd ?? "",
      startedAt: ts,
      updatedAt: ts,
      pendingDelegations: {},
    };
    state.floors[sessionId] = f;
    pruneFloors(state);
  }
  return f;
}

/** The main thread sits at the desk of the agent its session was started with (the Tech Lead by default). */
function mainRole(floor: Floor | undefined): string {
  return floor?.launch?.agent ? roleFromAgentType(floor.launch.agent) : "tech-lead";
}

function ensureAgent(state: OfficeState, sessionId: string, agentId: string | null, agentType: string | null, ts: number): AgentInstance {
  const key = agentKey(sessionId, agentId);
  let a = state.agents[key];
  if (!a) {
    a = {
      key,
      sessionId,
      agentId,
      role: agentId === null ? mainRole(state.floors[sessionId]) : roleFromAgentType(agentType),
      rawType: agentType,
      parentKey: null,
      status: "working",
      bubble: "",
      startedAt: ts,
      updatedAt: ts,
      toolCount: 0,
    };
    state.agents[key] = a;
  } else if (agentType && !a.rawType && agentId !== null) {
    a.rawType = agentType;
    a.role = roleFromAgentType(agentType);
  }
  return a;
}

function pruneDone(state: OfficeState, sessionId: string) {
  const done = Object.values(state.agents)
    .filter((a) => a.sessionId === sessionId && a.status === "done")
    .sort((x, y) => (x.endedAt ?? 0) - (y.endedAt ?? 0));
  for (const a of done.slice(0, Math.max(0, done.length - MAX_DONE_PER_FLOOR))) delete state.agents[a.key];
}

function pruneFloors(state: OfficeState) {
  const floors = Object.values(state.floors);
  if (floors.length <= MAX_FLOORS) return;
  const oldest = floors.sort((a, b) => (a.endedAt ? 0 : 1) - (b.endedAt ? 0 : 1) || a.updatedAt - b.updatedAt);
  for (const f of oldest.slice(0, floors.length - MAX_FLOORS)) {
    delete state.floors[f.sessionId];
    for (const a of Object.values(state.agents)) if (a.sessionId === f.sessionId) delete state.agents[a.key];
  }
}
