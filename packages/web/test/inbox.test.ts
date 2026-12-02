import { describe, expect, it } from "vitest";
import { cardTiming, leaveKind, parseDiff, URGENT_S } from "../src/inboxView.ts";

describe("inbox card timing", () => {
  const item = { createdAt: 0, expiresAt: 240_000 };
  it("counts down and fills the bar by the share of time left", () => {
    expect(cardTiming(item, 130_000)).toEqual({ left: 110, pct: (110 / 240) * 100, urgent: false });
  });
  it("turns urgent below 15 s", () => {
    expect(cardTiming(item, 240_000 - (URGENT_S - 1) * 1000).urgent).toBe(true);
    expect(cardTiming(item, 240_000 - URGENT_S * 1000).urgent).toBe(false);
    expect(cardTiming(item, 300_000)).toMatchObject({ left: 0, pct: 0, urgent: true });
  });
});

describe("how a card left", () => {
  it("uses what this page sent", () => {
    expect(leaveKind("allow", 10_000, 0)).toBe("approved");
    expect(leaveKind("allow_always", 10_000, 0)).toBe("approved");
    expect(leaveKind("deny", 10_000, 0)).toBe("denied");
    expect(leaveKind("answer", 10_000, 0)).toBe("answered");
    expect(leaveKind("pass", 10_000, 0)).toBe("handed-back");
  });
  it("tells a timeout from an answer in the terminal", () => {
    expect(leaveKind(undefined, 10_000, 9_000)).toBe("timed-out");
    expect(leaveKind(undefined, 10_000, 2_000)).toBe("elsewhere");
  });
});

describe("diff preview", () => {
  it("splits the file line, changes and the 'more' note", () => {
    const { file, lines } = parseDiff("src/a.ts\n- old\n+ new\n  same\n… 3 more lines");
    expect(file).toBe("src/a.ts");
    expect(lines.map((l) => l.kind)).toEqual(["del", "add", "ctx", "more"]);
  });
});
