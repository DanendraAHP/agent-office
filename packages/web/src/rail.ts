// When the inbox panel opens and folds back into its rail. Pure, so the rules have tests.
//
// - A new card opens the panel and pulses the rail. If the EM is typing in the Directory,
//   a peek card appears next to the rail instead, so the panel doesn't pull the layout from under them.
// - In "auto" mode the panel folds back 3 s after the last card is gone.
// - Opening the panel from the rail pins it open ("pinned"); collapsing it returns to "auto".

export interface RailState {
  open: boolean;
  mode: "auto" | "pinned";
  /** Inbox item ids already seen, to spot new arrivals. */
  seen: string[];
  /** When the inbox became empty, for the auto-collapse delay. */
  emptySince: number | null;
  /** A new item shown as a peek card while the EM is busy. */
  peek: string | null;
  /** Last time a card arrived (restarts the rail pulse). */
  pulseAt: number;
}

export const AUTO_COLLAPSE_MS = 3000;

export const initialRail: RailState = { open: false, mode: "auto", seen: [], emptySince: null, peek: null, pulseAt: 0 };

/** Feed the current inbox ids (oldest first). `busy` means the EM is typing in the Directory. */
export function railUpdate(s: RailState, input: { ids: string[]; now: number; busy: boolean }): RailState {
  const { ids, now, busy } = input;
  const fresh = ids.filter((id) => !s.seen.includes(id));
  const next: RailState = { ...s, seen: ids };
  if (fresh.length) {
    next.pulseAt = now;
    if (busy && !s.open) next.peek = fresh[fresh.length - 1];
    else {
      next.open = true;
      next.peek = null;
    }
  }
  if (next.peek && !ids.includes(next.peek)) next.peek = null;
  if (ids.length) next.emptySince = null;
  else {
    next.emptySince = s.emptySince ?? now;
    if (next.mode === "auto" && next.open && now - next.emptySince >= AUTO_COLLAPSE_MS) next.open = false;
  }
  return same(s, next) ? s : next;
}

/** The EM opened the panel from the rail: keep it open even when empty. */
export const railPin = (s: RailState): RailState => ({ ...s, open: true, mode: "pinned", peek: null });

/** The EM folded the panel into the rail. */
export const railCollapse = (s: RailState): RailState => ({ ...s, open: false, mode: "auto", peek: null });

/** The EM clicked the peek card. */
export const railOpenPeek = (s: RailState): RailState => ({ ...s, open: true, peek: null });

export const railDismissPeek = (s: RailState): RailState => ({ ...s, peek: null });

function same(a: RailState, b: RailState) {
  return (
    a.open === b.open &&
    a.mode === b.mode &&
    a.emptySince === b.emptySince &&
    a.peek === b.peek &&
    a.pulseAt === b.pulseAt &&
    a.seen.length === b.seen.length &&
    a.seen.every((id, i) => id === b.seen[i])
  );
}
