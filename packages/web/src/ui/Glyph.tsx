// Status shapes, used everywhere a status appears, so meaning never depends on color alone.
import type { GlyphKind } from "../strip.ts";

const LABEL: Record<GlyphKind, string> = {
  working: "Working",
  reviewing: "Reviewing",
  waiting: "Waiting for you",
  idle: "Idle",
  absent: "Not on this task",
  closed: "Floor closed",
  failed: "Failed",
  starting: "Starting",
  done: "Done",
};

export function Glyph({ kind, label }: { kind: GlyphKind; label?: string }) {
  return (
    <i className={`glyph g-${kind}`} role="img" aria-label={label ?? LABEL[kind]}>
      {kind === "failed" ? "✕" : null}
    </i>
  );
}
