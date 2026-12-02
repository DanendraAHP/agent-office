import { describe, expect, it } from "vitest";
import { computeSeating, createDefaultLayout, deskSeat, resolveRoster, roomAt, type AgentInstance, type AgentTemplate } from "../src/index.ts";

const roster = resolveRoster([
  { id: "be-engineer", displayName: "BE Engineer", description: "d", room: "be-room" },
  { id: "qa-engineer", displayName: "QA", description: "d", room: "qa-lab" },
  { id: "tech-lead", displayName: "Tech Lead", description: "d", room: "tech-lead" },
  { id: "engineer", displayName: "Engineer", abstract: true },
] as AgentTemplate[]).resolved;

const agent = (key: string, role: string, extra: Partial<AgentInstance> = {}): AgentInstance => ({
  key,
  sessionId: "s",
  agentId: key,
  role,
  rawType: role,
  parentKey: null,
  status: "working",
  bubble: "",
  startedAt: 1,
  updatedAt: 1,
  toolCount: 0,
  ...extra,
});

describe("default layout", () => {
  it("puts every piece of furniture inside the office and every desk inside a room", () => {
    const l = createDefaultLayout();
    for (const f of l.furniture) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.x).toBeLessThanOrEqual(l.width);
      expect(f.z).toBeLessThanOrEqual(l.depth);
      if (f.type === "desk") expect(roomAt(l, f.x, f.z), `desk ${f.id}`).toBeDefined();
    }
    const ids = l.furniture.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("places desk seats behind the desk", () => {
    const seat = deskSeat({ id: "d", type: "desk", x: 5, z: 5, rot: 0 });
    expect(seat.x).toBeCloseTo(5);
    expect(seat.z).toBeCloseTo(4.15);
  });
});

describe("computeSeating", () => {
  const layout = createDefaultLayout();

  it("seats two BE engineers at separate BE desks and shows idle roster roles dimmed", () => {
    const s = computeSeating({ layout, roster, agents: [agent("a1", "be-engineer"), agent("a2", "be-engineer", { startedAt: 2 })] });
    expect(s.agents.a1.roomId).toBe("be-room");
    expect(s.agents.a2.roomId).toBe("be-room");
    expect(s.agents.a1.deskId).not.toBe(s.agents.a2.deskId);
    const idleRoles = s.idle.map((i) => i.role);
    expect(idleRoles).toContain("qa-engineer");
    expect(idleRoles).toContain("tech-lead");
    expect(idleRoles).not.toContain("be-engineer");
    expect(idleRoles).not.toContain("engineer");
    expect(s.em?.roomId).toBe("em-office");
  });

  it("sends finished agents to the pantry and unknown roles to the hot desks", () => {
    const s = computeSeating({ layout, roster, agents: [agent("d1", "be-engineer", { status: "done", endedAt: 5 }), agent("x1", "some-custom-agent")] });
    expect(s.agents.d1.roomId).toBe("pantry");
    expect(s.agents.x1.roomId).toBe("hot-desks");
  });

  it("lets agents stand when a room runs out of desks", () => {
    const many = Array.from({ length: 5 }, (_, i) => agent(`q${i}`, "qa-engineer", { startedAt: i }));
    const s = computeSeating({ layout, roster, agents: many });
    const withDesk = many.filter((a) => s.agents[a.key].deskId);
    expect(withDesk).toHaveLength(2);
    expect(many.every((a) => s.agents[a.key].roomId === "qa-lab")).toBe(true);
  });
});
