import { applyEvent, createState, type AgentInstance, type Floor, type OfficeState } from "@claude-office/shared";
import { describe, expect, it } from "vitest";
import { floorTab, shortPath, stripState, TERMINAL_HINT_MS, type StripInput } from "../src/strip.ts";

const SID = "11111111-2222-3333-4444-555555555555";
const T0 = 1_700_000_000_000;

function launched(at = T0): OfficeState {
  const s = createState();
  applyEvent(s, { kind: "floor_launch", ts: at, sessionId: SID, cwd: "C:\\Users\\em\\code\\budget", name: "REV-1", agent: "claude-office:tech-lead", terminal: "Windows Terminal", task: "add a filter" });
  return s;
}

const input = (office: OfficeState | null, patch: Partial<StripInput> = {}): StripInput => ({
  connection: "open",
  attempt: 0,
  lastSeen: T0,
  editing: false,
  office,
  floorId: SID,
  now: T0 + 1000,
  hiddenHints: [],
  absent: 0,
  ...patch,
});

const agents = (s: OfficeState): AgentInstance[] => Object.values(s.agents);
const floor = (s: OfficeState): Floor => s.floors[SID];

describe("floor strip", () => {
  it("shows connection problems before anything else", () => {
    expect(stripState(input(null, { connection: "connecting" }), []).kind).toBe("connecting");
    expect(stripState(input(launched(), { connection: "closed", attempt: 3 }), [])).toEqual({ kind: "offline", attempt: 3, asOf: T0 });
    expect(stripState(input(launched(), { editing: true }), []).kind).toBe("editing");
  });

  it("shows the empty state when there are no floors, not an overlay", () => {
    expect(stripState(input(createState(), { floorId: null }), []).kind).toBe("empty");
  });

  it("follows a launch: starting, then the terminal hint, then live once a hook arrives", () => {
    const s = launched();
    expect(stripState(input(s), agents(s)).kind).toBe("starting");
    const late = input(s, { now: T0 + TERMINAL_HINT_MS + 1 });
    expect(stripState(late, agents(s)).kind).toBe("hint");
    expect(stripState({ ...late, hiddenHints: [SID] }, agents(s)).kind).toBe("starting");
    applyEvent(s, { kind: "prompt", ts: T0 + 7000, sessionId: SID, cwd: "C:\\Users\\em\\code\\budget", prompt: "add a filter", isTaskNotification: false });
    const live = stripState(input(s, { now: T0 + 8000 }), agents(s));
    expect(live.kind).toBe("live");
  });

  it("shows a failed launch with its error", () => {
    const s = launched();
    applyEvent(s, { kind: "floor_launch_status", ts: T0 + 500, sessionId: SID, state: "failed", error: "claude was not found on PATH" });
    expect(stripState(input(s), agents(s))).toMatchObject({ kind: "failed", error: "claude was not found on PATH" });
  });

  it("reports all quiet when nobody works, reviews or waits", () => {
    const s = launched();
    applyEvent(s, { kind: "prompt", ts: T0 + 100, sessionId: SID, cwd: "C:\\x", prompt: "hi", isTaskNotification: false });
    applyEvent(s, { kind: "stop", ts: T0 + 200, sessionId: SID });
    const st = stripState(input(s, { now: T0 + 60_000, absent: 9 }), agents(s));
    expect(st).toMatchObject({ kind: "live", quiet: true, counts: { working: 0, idle: 1, absent: 9 } });
  });
});

describe("floor tabs", () => {
  it("say what the floor is doing, and 'as of' while offline", () => {
    const s = launched();
    expect(floorTab(s, floor(s), T0 + 1000, "waiting for you", null)).toMatchObject({ glyph: "starting", sub: "starting in Windows Terminal…", tone: "starting" });
    applyEvent(s, { kind: "floor_launch_status", ts: T0 + 500, sessionId: SID, state: "running", pid: 42 });
    expect(floorTab(s, floor(s), T0 + 1000, "waiting for you", null)).toMatchObject({ glyph: "idle", sub: "open in terminal" });
    s.inbox.push({ id: "p1", kind: "permission", sessionId: SID, agentKey: `${SID}:main`, preview: { title: "Run", body: "ls", format: "shell" }, createdAt: T0, expiresAt: T0 + 60_000 });
    expect(floorTab(s, floor(s), T0 + 1000, "awaits the Jarl", null)).toMatchObject({ glyph: "waiting", sub: "awaits the Jarl", tone: "waiting" });
    expect(floorTab(s, floor(s), T0 + 1000, "waiting for you", T0).sub).toMatch(/^as of \d\d:\d\d$/);
  });

  it("mark a failed launch", () => {
    const s = launched();
    applyEvent(s, { kind: "floor_launch_status", ts: T0 + 500, sessionId: SID, state: "failed", error: "nope" });
    expect(floorTab(s, floor(s), T0 + 1000, "waiting for you", null)).toMatchObject({ glyph: "failed", tone: "failed" });
  });
});

describe("shortPath", () => {
  it("replaces the home folder with ~ on any platform", () => {
    expect(shortPath("C:\\Users\\em\\code\\budget", "C:\\Users\\em")).toBe("~/code/budget");
    expect(shortPath("/home/em/code", "/home/em/")).toBe("~/code");
    expect(shortPath("/home/emma/code", "/home/em")).toBe("/home/emma/code");
    expect(shortPath("D:\\work", "")).toBe("D:/work");
  });
});
