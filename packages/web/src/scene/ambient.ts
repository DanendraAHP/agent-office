// Ambient effects (snow, flicker, spinning holograms) run only when the EM turned them on and the system
// doesn't ask for reduced motion.
import { useReducedMotion } from "../motion.ts";
import { useStore } from "../store.ts";
import { ambientOn } from "./ambientRules.ts";

export { ambientOn, blinkScale, REDUCED_WALK_MS } from "./ambientRules.ts";

export function useAmbient(): boolean {
  const setting = useStore((s) => s.settings?.ambient ?? false);
  return ambientOn(setting, useReducedMotion());
}

export function useTheme() {
  return useStore((s) => s.settings?.theme ?? "modern");
}
