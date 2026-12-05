// New floor popover helpers (design 4a). Pure.

export const floorSlug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/** The branch `claude --worktree <name>` creates for a floor. */
export const branchFor = (floorName: string) => `worktree-${floorSlug(floorName) || "…"}`;

export interface Placement {
  left: number;
  top: number;
  /** The arrow's x inside the popover, pointing at the middle of the tab. */
  arrow: number;
}

/** Under the + New floor tab, its arrow on the tab, and never past the window's edges. */
export function placeUnder(anchor: { left: number; width: number; bottom: number }, viewportWidth: number, width: number, margin = 12): Placement {
  const middle = anchor.left + anchor.width / 2;
  const left = Math.max(margin, Math.min(anchor.left - 22, viewportWidth - width - margin));
  return { left, top: anchor.bottom + 10, arrow: Math.max(18, Math.min(width - 18, middle - left)) };
}
