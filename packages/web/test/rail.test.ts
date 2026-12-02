import { describe, expect, it } from "vitest";
import { AUTO_COLLAPSE_MS, initialRail, railCollapse, railOpenPeek, railPin, railUpdate } from "../src/rail.ts";

const at = (now: number, ids: string[], busy = false) => ({ ids, now, busy });

describe("inbox rail", () => {
  it("opens when a card arrives and pulses the rail", () => {
    const s = railUpdate(initialRail, at(1000, ["a"]));
    expect(s).toMatchObject({ open: true, pulseAt: 1000, peek: null });
  });

  it("folds back 3 s after the inbox empties, in auto mode", () => {
    let s = railUpdate(initialRail, at(1000, ["a"]));
    s = railUpdate(s, at(2000, []));
    expect(s.open).toBe(true);
    s = railUpdate(s, at(2000 + AUTO_COLLAPSE_MS - 1, []));
    expect(s.open).toBe(true);
    s = railUpdate(s, at(2000 + AUTO_COLLAPSE_MS, []));
    expect(s.open).toBe(false);
  });

  it("stays open when pinned, even when empty", () => {
    let s = railPin(initialRail);
    s = railUpdate(s, at(1000, []));
    s = railUpdate(s, at(10_000, []));
    expect(s).toMatchObject({ open: true, mode: "pinned" });
  });

  it("stays folded after the EM folds it, until a new card arrives", () => {
    let s = railUpdate(initialRail, at(1000, ["a"]));
    s = railCollapse(s);
    s = railUpdate(s, at(2000, ["a"]));
    expect(s.open).toBe(false);
    s = railUpdate(s, at(3000, ["a", "b"]));
    expect(s.open).toBe(true);
  });

  it("shows a peek card instead of opening while the EM types in the Directory", () => {
    let s = railUpdate(initialRail, at(1000, ["a"], true));
    expect(s).toMatchObject({ open: false, peek: "a", pulseAt: 1000 });
    s = railOpenPeek(s);
    expect(s).toMatchObject({ open: true, peek: null });
  });

  it("drops the peek card when its item is answered elsewhere", () => {
    let s = railUpdate(initialRail, at(1000, ["a"], true));
    s = railUpdate(s, at(2000, [], true));
    expect(s.peek).toBeNull();
  });

  it("returns the same object when nothing changed (no re-render)", () => {
    const s = railUpdate(initialRail, at(1000, ["a"]));
    expect(railUpdate(s, at(1500, ["a"]))).toBe(s);
  });
});
