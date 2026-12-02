// One label per character, placed in priority order. A label that would overlap one already placed
// drops to its name only, then to its status shape. Pure, so the rules have tests.
import type { AgentStatus } from "@claude-office/shared";

export type LabelMode = "full" | "name" | "glyph" | "hidden";

export interface LabelInput {
  key: string;
  /** Screen position of the anchor above the head: the label's bottom centre. */
  x: number;
  y: number;
  h: number;
  wFull: number;
  wName: number;
  wGlyph: number;
  status: AgentStatus | "absent";
  isEm: boolean;
  /** A roster role that is not on this task. */
  dim: boolean;
  /** Hovered or selected. */
  focus: boolean;
}

const MARGIN_X = 4;
const MARGIN_Y = 2;

/** Lower is placed first: hovered/selected, You, waiting, reviewing, working, idle, the rest. */
export function labelPriority(l: Pick<LabelInput, "focus" | "isEm" | "status" | "dim">): number {
  if (l.focus) return 0;
  if (l.isEm) return 1;
  if (l.dim) return 9;
  switch (l.status) {
    case "waiting":
      return 2;
    case "reviewing":
      return 3;
    case "working":
      return 4;
    case "idle":
      return 5;
    default:
      return 6;
  }
}

/** The modes a label may take, best first. Waiting, selected and You never drop below their name. */
function modesFor(l: LabelInput): LabelMode[] {
  if (l.dim) return l.focus ? ["name"] : ["hidden"];
  if (l.focus || l.isEm || l.status === "waiting") return ["full", "name"];
  return ["full", "name", "glyph"];
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (r: Rect, q: Rect) => r.x < q.x + q.w + MARGIN_X && r.x + r.w + MARGIN_X > q.x && r.y < q.y + q.h + MARGIN_Y && r.y + r.h + MARGIN_Y > q.y;

export function placeLabels(items: LabelInput[]): Map<string, LabelMode> {
  const order = [...items].sort((a, b) => labelPriority(a) - labelPriority(b));
  const placed: Rect[] = [];
  const out = new Map<string, LabelMode>();
  for (const l of order) {
    const modes = modesFor(l);
    let chosen: LabelMode = modes[modes.length - 1];
    for (const mode of modes) {
      if (mode === "hidden") {
        chosen = "hidden";
        break;
      }
      const w = mode === "full" ? l.wFull : mode === "name" ? l.wName : l.wGlyph;
      const r = { x: l.x - w / 2, y: l.y - l.h, w, h: l.h };
      const last = mode === modes[modes.length - 1];
      if (last || !placed.some((q) => overlaps(r, q))) {
        chosen = mode;
        placed.push(r);
        break;
      }
    }
    out.set(l.key, chosen);
  }
  return out;
}
