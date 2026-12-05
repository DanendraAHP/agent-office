import { createDefaultLayout, type Layout, type Room } from "@claude-office/shared";
import { describe, expect, it } from "vitest";
import { dropNoop, seatCount, seatHint } from "../src/editorView.ts";
import { branchFor, placeUnder } from "../src/newFloor.ts";

const room: Room = { id: "data-room", name: "Data Room", kind: "work", x: 0, z: 0, w: 7, d: 7, floorColor: "#333", roles: ["data-engineer"] };
const desk = (id: string, x: number) => ({ id, type: "desk" as const, x, z: 2, rot: 0 });
const layout = (furniture: Layout["furniture"], rooms: Room[] = [room]): Layout => ({ id: "t", name: "T", version: 1, width: 20, depth: 20, rooms, furniture });
const names: Record<string, string> = { "data-engineer": "Data Engineer", "be-engineer": "BE Engineer" };
const nameOf = (id: string) => names[id] ?? id;

describe("the room's seat hint", () => {
  it("names the agent who would stand", () => {
    const l = layout([desk("a", 2), desk("b", 4), { id: "p", type: "plant", x: 1, z: 1, rot: 0 }, desk("outside", 12)]);
    expect(seatCount(room, l)).toBe(2);
    expect(seatHint(room, l, nameOf)).toBe("2 desks = 2 seats. A third Data Engineer would stand.");
    expect(seatHint(room, layout([desk("a", 2)]), nameOf)).toBe("1 desk = 1 seat. A second Data Engineer would stand.");
    const seven = layout(Array.from({ length: 7 }, (_, i) => desk(`d${i}`, 0.5 + i * 0.9)));
    expect(seatHint(room, seven, nameOf)).toBe("7 desks = 7 seats. An eighth Data Engineer would stand.");
  });

  it("covers shared rooms, empty rooms and the EM's own desk", () => {
    const shared = { ...room, roles: ["be-engineer", "data-engineer", "*"] };
    expect(seatHint(shared, layout([desk("a", 2)]), nameOf)).toBe("1 desk = 1 seat, shared by BE Engineer, Data Engineer and everyone without a room. A second agent would stand.");
    expect(seatHint({ ...room, roles: [] }, layout([desk("a", 2)]), nameOf)).toBe("1 desk = 1 seat. Add a role to seat agents here.");
    expect(seatHint(room, layout([]), nameOf)).toMatch(/^No desks here yet: agents of this room would stand/);
    const em = { ...room, kind: "em-office" as const };
    expect(seatCount(em, layout([desk("a", 2), desk("b", 4)]))).toBe(1);
    expect(seatHint(em, layout([desk("a", 2), desk("b", 4)]), nameOf)).toBe("1 desk (besides yours) = 1 seat. A second Data Engineer would stand.");
  });

  it("works on the default office", () => {
    const office = createDefaultLayout();
    const be = office.rooms.find((r) => r.id === "be-room")!;
    expect(seatHint(be, office, (id) => (id === "be-engineer" ? "BE Engineer" : id))).toBe("3 desks = 3 seats. A fourth BE Engineer would stand.");
  });
});

describe("editor history", () => {
  it("a click that moved nothing leaves no undo entry", () => {
    const l = layout([desk("a", 2)]);
    expect(dropNoop([l], structuredClone(l))).toEqual([]);
    const moved = layout([desk("a", 3)]);
    expect(dropNoop([l], moved)).toEqual([l]);
    expect(dropNoop([], l)).toEqual([]);
  });
});

describe("new floor popover", () => {
  it("previews the worktree branch", () => {
    expect(branchFor("REV-1290 export to CSV")).toBe("worktree-rev-1290-export-to-csv");
    expect(branchFor("  ")).toBe("worktree-…");
  });
  it("sits under the tab with its arrow on it, inside the window", () => {
    expect(placeUnder({ left: 157, width: 110, bottom: 48 }, 1440, 580)).toEqual({ left: 135, top: 58, arrow: 77 });
    const narrow = placeUnder({ left: 900, width: 110, bottom: 48 }, 1000, 580);
    expect(narrow.left).toBe(408);
    expect(narrow.arrow).toBe(547);
  });
});
