// Motion rules for the scene. Pure, so they can be tested without a browser.

/** Ambient effects are on: the setting, and no "reduce motion" from the system. */
export const ambientOn = (setting: boolean, reducedMotion: boolean) => setting && !reducedMotion;

/** Under reduced motion a character doesn't walk: it fades out and back in at its new spot (150 ms). */
export const REDUCED_WALK_MS = 150;

/** Size of a character during that fade, from 1 down to 0 and back, by time since it started. */
export function blinkScale(ms: number): number {
  const half = REDUCED_WALK_MS / 2;
  if (ms <= 0 || ms >= REDUCED_WALK_MS) return 1;
  return ms < half ? 1 - ms / half : (ms - half) / half;
}
