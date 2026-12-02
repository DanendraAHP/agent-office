import { describe, expect, it } from "vitest";
import { placeLabels, type LabelInput } from "../src/scene/labelLayout.ts";
import { dashCycle, roomDisplayName } from "../src/scene/sceneTheme.ts";

const label = (key: string, patch: Partial<LabelInput> = {}): LabelInput => ({
  key,
  x: 100,
  y: 100,
  h: 20,
  wFull: 200,
  wName: 90,
  wGlyph: 22,
  status: "working",
  isEm: false,
  dim: false,
  focus: false,
  ...patch,
});

describe("label placement", () => {
  it("shows every label in full when nothing overlaps", () => {
    const modes = placeLabels([label("a"), label("b", { y: 300 })]);
    expect([...modes.values()]).toEqual(["full", "full"]);
  });

  it("shrinks the less urgent of two overlapping labels: name, then status shape", () => {
    expect(placeLabels([label("idle", { status: "idle" }), label("waiting", { status: "waiting" })])).toEqual(
      new Map([
        ["waiting", "full"],
        ["idle", "glyph"],
      ]),
    );
    // Far enough apart for the name to fit but not the activity.
    const modes = placeLabels([label("work", { x: 100 }), label("idle", { status: "idle", x: 260 })]);
    expect(modes.get("work")).toBe("full");
    expect(modes.get("idle")).toBe("name");
  });

  it("never drops a waiting agent, You or the selected agent below its name", () => {
    const modes = placeLabels([label("w1", { status: "waiting" }), label("w2", { status: "waiting" }), label("em", { isEm: true }), label("sel", { focus: true, status: "idle" })]);
    expect(modes.get("sel")).toBe("full");
    expect(modes.get("em")).toBe("name");
    expect(modes.get("w1")).toBe("name");
    expect(modes.get("w2")).toBe("name");
  });

  it("hides roles that are not on this task until hovered", () => {
    expect(placeLabels([label("absent", { dim: true, status: "absent" })]).get("absent")).toBe("hidden");
    expect(placeLabels([label("absent", { dim: true, status: "absent", focus: true })]).get("absent")).toBe("name");
  });
});

describe("room names on the floor", () => {
  it("drop the worktree and you hints", () => {
    expect(roomDisplayName({ id: "be-room", name: "BE Room · Worktrees" }, "modern", true)).toBe("BE Room");
    expect(roomDisplayName({ id: "em-office", name: "EM Office · You" }, "modern", true)).toBe("EM Office");
  });

  it("use the theme's name for default rooms when themed names are on", () => {
    expect(roomDisplayName({ id: "em-office", name: "EM Office · You" }, "vikings", true)).toBe("Jarl's High Seat");
    expect(roomDisplayName({ id: "em-office", name: "EM Office · You" }, "vikings", false)).toBe("EM Office");
  });

  it("keep a name the EM chose", () => {
    expect(roomDisplayName({ id: "be-room", name: "Payments" }, "fantasy", true)).toBe("Payments");
    expect(roomDisplayName({ id: "my-room", name: "Studio" }, "fantasy", true)).toBe("Studio");
  });
});

describe("link dashes", () => {
  it("loop over a whole number of dash periods", () => {
    expect(dashCycle("7 5")).toBe(48);
    expect(dashCycle("10 3 2 3") % 18).toBe(0);
    expect(dashCycle("1.5 6") % 7.5).toBe(0);
  });
});
