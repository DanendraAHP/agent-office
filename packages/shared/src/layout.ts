// Default office layout and seating: which desk or spot each agent occupies.
import type { AgentInstance, Furniture, FurnitureType, Layout, ResolvedAgent, Room } from "./types.ts";

// ------------------------------------------------------------------ default layout

let fid = 0;
const f = (type: FurnitureType, x: number, z: number, rot = 0, color?: string): Furniture => ({ id: `f${++fid}`, type, x, z, rot, ...(color ? { color } : {}) });

const room = (id: string, name: string, x: number, z: number, w: number, d: number, roles: string[], extra: Partial<Room> = {}): Room => ({
  id,
  name,
  kind: "work",
  x,
  z,
  w,
  d,
  floorColor: "#2a3441",
  roles,
  ...extra,
});

/** A row of desks along the back wall of a room. Seats are behind the desk, facing the camera. */
function desks(r: Room, n: number, startOffset = 1.5, spacing = 2.2): Furniture[] {
  return Array.from({ length: n }, (_, i) => f("desk", r.x + startOffset + i * spacing, r.z + 2.4));
}

export function createDefaultLayout(): Layout {
  fid = 0;
  const rooms: Room[] = [
    room("ops", "Ops · SRE", 0, 0, 6, 7, ["sre"], { floorColor: "#26313a" }),
    room("be-room", "BE Room · Worktrees", 6, 0, 8, 7, ["be-engineer"]),
    room("em-office", "EM Office · You", 14, 0, 7, 7, [], { kind: "em-office", floorColor: "#4a3426" }),
    room("tech-lead", "Tech Lead", 21, 0, 5, 7, ["tech-lead"]),
    room("spec-desk", "Spec Desk", 26, 0, 5, 7, ["spec-writer"]),
    room("fe-room", "FE Room", 0, 7, 7, 7, ["fe-engineer"]),
    room("data-room", "Data Room", 7, 7, 7, 7, ["data-engineer"], { subtitle: "on demand" }),
    room("review-room", "Review Room", 14, 7, 7, 7, ["code-reviewer"], { kind: "meeting" }),
    room("security", "Security", 21, 7, 5, 7, ["security-reviewer"], { subtitle: "on demand" }),
    room("qa-lab", "QA Lab", 26, 7, 5, 7, ["qa-engineer"]),
    room("library", "Library", 0, 14, 10, 8, ["explore", "plan", "claude-code-guide", "tech-writer"], { kind: "library", floorColor: "#2d3a33" }),
    room("hot-desks", "Hot Desks", 10, 14, 10, 8, ["general-purpose", "*"], { subtitle: "contractors & others" }),
    room("pantry", "Pantry", 20, 14, 11, 8, [], { kind: "pantry", floorColor: "#3b3324" }),
  ];
  const R = Object.fromEntries(rooms.map((r) => [r.id, r]));
  const furniture: Furniture[] = [
    ...desks(R["ops"], 2),
    f("server-rack", 5.2, 5.6, 0),
    f("plant", 0.7, 6.3),
    ...desks(R["be-room"], 3),
    f("plant", 13.3, 6.3),
    f("desk", 17.5, 2.4),
    f("rug", 17.5, 4.6),
    f("sofa", 17.5, 6, 2),
    f("plant", 14.7, 0.9),
    f("lamp", 20.3, 0.9),
    ...desks(R["tech-lead"], 1, 2.5),
    f("whiteboard", 24.6, 5.2, 3),
    ...desks(R["spec-desk"], 1, 2.5),
    f("plant", 30.3, 6.3),
    ...desks(R["fe-room"], 2),
    f("plant", 0.7, 13.3),
    ...desks(R["data-room"], 2, 2),
    f("server-rack", 13.2, 12.6, 3),
    ...desks(R["review-room"], 2, 2.3),
    f("meeting-table", 17.5, 11.5),
    f("whiteboard", 14.4, 11.5, 1),
    ...desks(R["security"], 1, 2.5),
    f("plant", 25.3, 13.3),
    ...desks(R["qa-lab"], 2, 1.4, 2.2),
    f("plant", 30.3, 13.3),
    ...desks(R["library"], 2, 2.5, 3),
    f("bookshelf", 1, 19, 1),
    f("bookshelf", 1, 20.6, 1),
    f("bookshelf", 9.3, 19, 3),
    f("rug", 5, 19.2),
    f("lamp", 5, 21.2),
    ...desks(R["hot-desks"], 4, 1.4),
    f("plant", 10.7, 21.3),
    f("arcade", 19.2, 21.0, 3),
    f("meeting-table", 25.5, 18.2),
    f("coffee-machine", 21, 15, 0),
    f("water-cooler", 22.3, 15, 0),
    f("sofa", 29.6, 18.2, 3),
    f("plant", 30.3, 21.3),
    f("plant", 20.7, 21.3),
  ];
  return { id: "default", name: "Default office", version: 1, width: 31, depth: 22, rooms, furniture };
}

// ------------------------------------------------------------------ geometry helpers

/** Rotate a local offset by quarter turns (rot 0 = no turn, 1 = 90° clockwise seen from above). */
export function rotateOffset(dx: number, dz: number, rot: number): [number, number] {
  const r = ((rot % 4) + 4) % 4;
  if (r === 0) return [dx, dz];
  if (r === 1) return [-dz, dx];
  if (r === 2) return [-dx, -dz];
  return [dz, -dx];
}

export const roomContains = (r: Room, x: number, z: number) => x >= r.x && x < r.x + r.w && z >= r.z && z < r.z + r.d;

export const roomAt = (layout: Layout, x: number, z: number) => layout.rooms.find((r) => roomContains(r, x, z));

export interface Spot {
  x: number;
  z: number;
  /** Y rotation in radians the character should face. */
  facing: number;
  roomId: string | null;
  deskId?: string;
}

/** Where someone sitting at this desk stands: behind the desk, looking at the monitor. */
export function deskSeat(d: Furniture): { x: number; z: number; facing: number } {
  const [dx, dz] = rotateOffset(0, -0.85, d.rot);
  // Facing toward the desk: from seat to desk centre.
  return { x: d.x + dx, z: d.z + dz, facing: Math.atan2(-dx, -dz) };
}

// ------------------------------------------------------------------ seating

export interface SeatingInput {
  layout: Layout;
  roster: Record<string, ResolvedAgent>;
  /** Agents on the floor being shown (any status). */
  agents: AgentInstance[];
}

export interface Seating {
  /** agentKey → where that live agent goes. */
  agents: Record<string, Spot>;
  /** Roster roles with no live agent on this floor, drawn dimmed at their desk ("not on this task"). */
  idle: Array<{ role: string; spot: Spot }>;
  /** The EM's own desk. */
  em: Spot | null;
}

/** Find the room for a role: a room listing it, then the template's own `room`, then a room listing "*". */
export function roomForRole(layout: Layout, role: string, roster: Record<string, ResolvedAgent>): Room | undefined {
  return (
    layout.rooms.find((r) => r.roles.includes(role)) ??
    layout.rooms.find((r) => r.id === roster[role]?.room) ??
    layout.rooms.find((r) => r.roles.includes("*")) ??
    layout.rooms.find((r) => r.kind === "work")
  );
}

export function computeSeating({ layout, roster, agents }: SeatingInput): Seating {
  const desksByRoom = new Map<string, Furniture[]>();
  for (const item of layout.furniture) {
    if (item.type !== "desk") continue;
    const r = roomAt(layout, item.x, item.z);
    if (!r) continue;
    const list = desksByRoom.get(r.id) ?? [];
    list.push(item);
    desksByRoom.set(r.id, list);
  }
  for (const list of desksByRoom.values()) list.sort((a, b) => a.x - b.x || a.z - b.z);

  const result: Seating = { agents: {}, idle: [], em: null };
  const emRoom = layout.rooms.find((r) => r.kind === "em-office");
  const emDesk = emRoom ? desksByRoom.get(emRoom.id)?.shift() : undefined;
  if (emDesk) result.em = { ...deskSeat(emDesk), roomId: emRoom!.id, deskId: emDesk.id };
  else if (emRoom) result.em = { x: emRoom.x + emRoom.w / 2, z: emRoom.z + emRoom.d / 2, facing: 0, roomId: emRoom.id };

  const pantry = layout.rooms.find((r) => r.kind === "pantry") ?? layout.rooms.find((r) => r.kind === "lobby");
  let pantryIndex = 0;
  const standingIndex = new Map<string, number>();

  const live = agents.filter((a) => a.status !== "done").sort((a, b) => a.startedAt - b.startedAt);
  const done = agents.filter((a) => a.status === "done").sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0));

  for (const a of live) {
    const r = roomForRole(layout, a.role, roster);
    if (!r) continue;
    const desk = desksByRoom.get(r.id)?.shift();
    if (desk) result.agents[a.key] = { ...deskSeat(desk), roomId: r.id, deskId: desk.id };
    else {
      const i = standingIndex.get(r.id) ?? 0;
      standingIndex.set(r.id, i + 1);
      result.agents[a.key] = { ...standingSpot(r, i), roomId: r.id };
    }
  }
  for (const a of done) {
    if (pantry) result.agents[a.key] = { ...standingSpot(pantry, pantryIndex++), roomId: pantry.id };
  }

  const liveRoles = new Set(live.map((a) => a.role));
  const shown = Object.values(roster)
    .filter((r) => !r.abstract && !liveRoles.has(r.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const r of shown) {
    const room = layout.rooms.find((x) => x.roles.includes(r.id)) ?? layout.rooms.find((x) => x.id === r.room);
    if (!room) continue;
    const desk = desksByRoom.get(room.id)?.shift();
    if (desk) result.idle.push({ role: r.id, spot: { ...deskSeat(desk), roomId: room.id, deskId: desk.id } });
  }
  return result;
}

/** Spots in a loose grid around the middle of a room, facing the camera. */
function standingSpot(r: Room, i: number): { x: number; z: number; facing: number } {
  const cols = Math.max(1, Math.floor((r.w - 1) / 1.2));
  const col = i % cols;
  const row = Math.floor(i / cols);
  const x = r.x + 0.9 + col * 1.2 + (row % 2) * 0.4;
  const z = r.z + r.d / 2 + row * 1.1;
  return { x: Math.min(x, r.x + r.w - 0.6), z: Math.min(z, r.z + r.d - 0.6), facing: Math.PI / 4 };
}

// ------------------------------------------------------------------ built-in subagents

const BUILTIN_NAMES: Record<string, string> = {
  explore: "Explorer",
  plan: "Planner",
  "general-purpose": "Generalist",
  "claude-code-guide": "Docs Guide",
  "statusline-setup": "Statusline Setup",
  "tech-lead": "Tech Lead",
};

/** Display name for a role: from the roster, a built-in name, or the role id in title case. */
export function displayNameFor(role: string, roster: Record<string, ResolvedAgent>): string {
  if (roster[role]) return roster[role].displayName;
  if (BUILTIN_NAMES[role]) return BUILTIN_NAMES[role];
  return role.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
