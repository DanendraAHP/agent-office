// Pure rules for inbox cards: timing, how a card leaves, and diff previews.
import type { InboxItem } from "@claude-office/shared";

/** Below this, a card warms to orange and says when it goes back to the terminal. */
export const URGENT_S = 15;

export interface CardTiming {
  /** Whole seconds until the request goes back to the terminal. */
  left: number;
  /** Share of the waiting time left, 0..100. */
  pct: number;
  urgent: boolean;
}

export function cardTiming(item: Pick<InboxItem, "createdAt" | "expiresAt">, now: number): CardTiming {
  const left = Math.max(0, Math.round((item.expiresAt - now) / 1000));
  const total = Math.max(1, item.expiresAt - item.createdAt);
  const pct = Math.max(0, Math.min(100, ((item.expiresAt - now) / total) * 100));
  return { left, pct, urgent: left < URGENT_S };
}

export type LeaveKind = "approved" | "denied" | "answered" | "handed-back" | "timed-out" | "elsewhere";

/** How long a card that left stays on screen: answered here collapses at once; others leave a receipt. */
export const LEAVE_MS: Record<LeaveKind, number> = {
  approved: 220,
  denied: 220,
  answered: 220,
  // The receipt already showed for the 4 s undo window.
  "handed-back": 1000,
  "timed-out": 5000,
  elsewhere: 5000,
};

/** Why a card disappeared from the inbox. `action` is what this page sent, if anything. */
export function leaveKind(action: string | undefined, expiresAt: number, now: number): LeaveKind {
  if (action === "allow" || action === "allow_always") return "approved";
  if (action === "deny") return "denied";
  if (action === "answer") return "answered";
  if (action === "pass") return "handed-back";
  return now >= expiresAt - 1500 ? "timed-out" : "elsewhere";
}

export interface DiffLine {
  kind: "add" | "del" | "ctx" | "more";
  text: string;
}

/** Split a diff preview body: the first line is the file, then "- "/"+ " lines, maybe a "… N more lines" note. */
export function parseDiff(body: string): { file: string; lines: DiffLine[] } {
  const [file = "", ...rest] = body.split("\n");
  const lines = rest.map((text): DiffLine => {
    if (text.startsWith("+ ")) return { kind: "add", text };
    if (text.startsWith("- ")) return { kind: "del", text };
    if (/^… \d+ more lines$/.test(text)) return { kind: "more", text };
    return { kind: "ctx", text };
  });
  return { file, lines };
}
