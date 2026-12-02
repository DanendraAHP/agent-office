// Derived view data shared by the 3D scene and the HTML panels.
import { displayNameFor, type AgentInstance, type AgentStatus, type OfficeState, type ResolvedAgent } from "@claude-office/shared";

export const STATUS_COLOR: Record<AgentStatus | "absent", string> = {
  working: "#4ade80",
  reviewing: "#facc15",
  waiting: "#fb923c",
  idle: "#9ca3af",
  done: "#64748b",
  absent: "#475569",
};

export const STATUS_LABEL: Record<AgentStatus | "absent", string> = {
  working: "Working",
  reviewing: "Reviewing",
  waiting: "Waiting for you",
  idle: "Idle",
  done: "Done",
  absent: "Not on this task",
};

/** Finished subagents stay visible (walking to the pantry) for this long. */
export const DONE_VISIBLE_MS = 45_000;

export interface Avatar {
  shirt: string;
  skin: string;
  hair: string;
  accessory: ResolvedAgent["avatar"]["accessory"];
}

const BUILTIN_AVATARS: Record<string, Partial<Avatar>> = {
  explore: { shirt: "#14b8a6", accessory: "glasses" },
  plan: { shirt: "#6366f1", accessory: "glasses" },
  "general-purpose": { shirt: "#94a3b8", accessory: "cap" },
  "claude-code-guide": { shirt: "#d97706", accessory: "glasses" },
  "tech-lead": { shirt: "#f97316", accessory: "tie" },
};

function hashColor(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 55% 55%)`;
}

export function avatarFor(role: string, roster: Record<string, ResolvedAgent> | undefined): Avatar {
  const r = roster?.[role];
  if (r) return r.avatar;
  const b = BUILTIN_AVATARS[role] ?? {};
  return { shirt: b.shirt ?? hashColor(role), skin: "#e8b48a", hair: "#3b2a20", accessory: b.accessory ?? "none" };
}

/** Agents to draw for a floor: everyone still active, plus recently finished subagents. */
export function visibleAgents(office: OfficeState | null, floorId: string | null, now: number): AgentInstance[] {
  if (!office || !floorId) return [];
  return Object.values(office.agents).filter(
    (a) => a.sessionId === floorId && (a.status !== "done" || (a.agentId !== null && now - (a.endedAt ?? a.updatedAt) < DONE_VISIBLE_MS)),
  );
}

/** Display names with numbers when the same role appears more than once ("BE Engineer 1", "BE Engineer 2"). */
export function agentNames(agents: AgentInstance[], roster: Record<string, ResolvedAgent> | undefined): Record<string, string> {
  const byRole = new Map<string, AgentInstance[]>();
  for (const a of agents) {
    if (a.status === "done") continue;
    byRole.set(a.role, [...(byRole.get(a.role) ?? []), a]);
  }
  const out: Record<string, string> = {};
  for (const a of agents) {
    const base = displayNameFor(a.role, roster ?? {});
    const same = byRole.get(a.role) ?? [];
    const sorted = [...same].sort((x, y) => x.startedAt - y.startedAt);
    out[a.key] = sorted.length > 1 && a.status !== "done" ? `${base} ${sorted.indexOf(a) + 1}` : base;
  }
  return out;
}

export function floorActivity(office: OfficeState, floorId: string): "waiting" | "working" | "idle" | "ended" {
  const floor = office.floors[floorId];
  if (office.inbox.some((i) => i.sessionId === floorId)) return "waiting";
  if (floor?.endedAt) return "ended";
  const agents = Object.values(office.agents).filter((a) => a.sessionId === floorId);
  if (agents.some((a) => a.status === "working" || a.status === "reviewing")) return "working";
  return "idle";
}

export function timeAgo(ts: number, now: number): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return clockLabel(ts, now);
}

export function clockLabel(ts: number, now: number): string {
  const d = new Date(ts);
  const today = new Date(now);
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  if (d.toDateString() === today.toDateString()) return `today ${hm}`;
  const y = new Date(now - 86_400_000);
  if (d.toDateString() === y.toDateString()) return `yesterday ${hm}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${hm}`;
}

export const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
