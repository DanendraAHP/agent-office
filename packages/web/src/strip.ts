// What the floor strip and the floor tabs show. Pure, so the state rules have tests.
import type { AgentInstance, Floor, OfficeState } from "@claude-office/shared";
import { clockLabel, floorActivity, timeAgo } from "./view.ts";

export type GlyphKind = "working" | "reviewing" | "waiting" | "idle" | "absent" | "closed" | "failed" | "starting" | "done";

/** A launched terminal that sent no hook after this long gets the "type your first task there" hint. */
export const TERMINAL_HINT_MS = 6000;

export interface FloorCounts {
  working: number;
  reviewing: number;
  waiting: number;
  idle: number;
  absent: number;
}

export type StripState =
  | { kind: "connecting" }
  | { kind: "offline"; attempt: number; asOf: number | null }
  | { kind: "editing" }
  | { kind: "empty" }
  | { kind: "no-floor" }
  | { kind: "failed"; floor: Floor; error: string }
  | { kind: "starting"; floor: Floor; terminal: string }
  | { kind: "hint"; floor: Floor; terminal: string }
  | { kind: "closed"; floor: Floor; error?: string }
  | { kind: "live"; floor: Floor; openIn?: string; counts: FloorCounts; quiet: boolean };

export interface StripInput {
  connection: "connecting" | "open" | "closed" | "unauthorized";
  attempt: number;
  lastSeen: number | null;
  editing: boolean;
  office: OfficeState | null;
  floorId: string | null;
  now: number;
  /** Floors whose terminal hint the EM hid. */
  hiddenHints: readonly string[];
  /** Agents of the floor that are not on this task (from seating). */
  absent: number;
}

export function floorCounts(office: OfficeState, floorId: string, agents: AgentInstance[], absent: number): FloorCounts {
  const live = agents.filter((a) => a.status !== "done");
  return {
    working: live.filter((a) => a.status === "working").length,
    reviewing: live.filter((a) => a.status === "reviewing").length,
    waiting: office.inbox.filter((i) => i.sessionId === floorId).length,
    idle: live.filter((a) => a.status === "idle").length,
    absent,
  };
}

/** Pick the one state the floor strip shows, most urgent first. */
export function stripState(input: StripInput, agents: AgentInstance[]): StripState {
  const { connection, office, floorId, now } = input;
  if (connection === "connecting" || (connection === "open" && !office)) return { kind: "connecting" };
  if (connection === "closed") return { kind: "offline", attempt: input.attempt, asOf: input.lastSeen };
  if (input.editing) return { kind: "editing" };
  if (!office || Object.keys(office.floors).length === 0) return { kind: "empty" };
  const floor = floorId ? office.floors[floorId] : undefined;
  if (!floor) return { kind: "no-floor" };

  const launch = floor.launch;
  if (launch?.state === "failed") return { kind: "failed", floor, error: launch.error ?? "unknown error" };
  const waitingForHooks = !!launch && (launch.state === "starting" || launch.state === "running") && !floor.endedAt && !floor.sessionCwd;
  if (waitingForHooks && now - launch.at > TERMINAL_HINT_MS && !input.hiddenHints.includes(floor.sessionId)) return { kind: "hint", floor, terminal: launch.terminal };
  if (launch?.state === "starting" && !floor.endedAt) return { kind: "starting", floor, terminal: launch.terminal };
  if (floor.endedAt) return { kind: "closed", floor, error: launch?.state === "closed" ? launch.error : undefined };

  const counts = floorCounts(office, floor.sessionId, agents, input.absent);
  return {
    kind: "live",
    floor,
    openIn: launch?.state === "running" ? launch.terminal : undefined,
    counts,
    quiet: counts.working + counts.reviewing + counts.waiting === 0,
  };
}

export interface TabView {
  glyph: GlyphKind;
  sub: string;
  tone: "normal" | "waiting" | "starting" | "failed" | "closed";
}

/** The status shape and second line of a floor tab. `waitingText` is the (possibly themed) "waiting for you". */
export function floorTab(office: OfficeState, floor: Floor, now: number, waitingText: string, asOf: number | null): TabView {
  const view = tabState(office, floor, now, waitingText);
  return asOf !== null ? { ...view, sub: `as of ${hhmm(asOf)}` } : view;
}

function tabState(office: OfficeState, floor: Floor, now: number, waitingText: string): TabView {
  const launch = floor.launch;
  if (launch?.state === "failed") return { glyph: "failed", sub: "failed to start", tone: "failed" };
  if (launch?.state === "starting" && !floor.endedAt) return { glyph: "starting", sub: `starting in ${launch.terminal}…`, tone: "starting" };
  const act = floorActivity(office, floor.sessionId);
  if (act === "waiting") return { glyph: "waiting", sub: waitingText, tone: "waiting" };
  if (act === "ended") return { glyph: "closed", sub: `closed ${clockLabel(floor.endedAt!, now)}`, tone: "closed" };
  if (act === "working") return { glyph: "working", sub: "working", tone: "normal" };
  if (launch?.state === "running" && !floor.sessionCwd) return { glyph: "idle", sub: "open in terminal", tone: "normal" };
  return { glyph: "idle", sub: `quiet since ${timeAgo(floor.updatedAt, now)}`, tone: "normal" };
}

export const hhmm = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

/** Shorten a folder for display: the home folder becomes ~ and Windows slashes turn forward. */
export function shortPath(p: string, home: string): string {
  const norm = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/, "");
  const path = norm(p);
  const h = norm(home);
  if (h && (path.toLowerCase() === h.toLowerCase() || path.toLowerCase().startsWith(h.toLowerCase() + "/"))) return "~" + path.slice(h.length);
  return path;
}
