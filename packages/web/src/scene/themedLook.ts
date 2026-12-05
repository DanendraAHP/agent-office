// Outfits per theme, ported from the design's office-scene.js (addPerson's Viking branch and themedLook).
// Returns the extra pieces for the body and for the head; the base figure stays in Character.tsx.
import type { ThemeId } from "@claude-office/shared";
import * as THREE from "three";
import type { Avatar } from "../view.ts";
import { Kit, mix, type Opts } from "./kit.ts";

export interface LookInput {
  accessory: Avatar["accessory"];
  /** The shirt colour as drawn (already darkened in Futuristic). */
  shirt: string;
  hair: string;
  opacity: number;
  isEm: boolean;
  reviewer: boolean;
}

export interface Look {
  body: THREE.Group;
  head: THREE.Group;
}

/** Viking hair: the role's colour turned into a northern shade. */
export function vikingHair(hair: string): string {
  return ({ "#1f2937": "#3a2a1c", "#9ca3af": "#d9d4c8", "#a16207": "#c9a25a" } as Record<string, string>)[hair] ?? "#a5582e";
}

/** The shirt drawn in each theme: Futuristic suits are darker, with a light stripe added on top. */
export function themedShirt(theme: ThemeId, shirt: string): string {
  return theme === "futuristic" ? mix(shirt, "#0b1020", 0.45) : shirt;
}

export function buildLook(theme: ThemeId, p: LookInput): Look | null {
  if (theme === "modern") return null;
  const k = new Kit();
  const body = new THREE.Group();
  const head = new THREE.Group();
  const op = p.opacity;
  const o = (extra: Opts = {}): Opts => ({ ...extra, opacity: op });
  const B = (g: THREE.Object3D, s: [number, number, number], pos: [number, number, number], c: string, extra: Opts = {}) => k.box(g, s, pos, c, o(extra));
  const acc = p.accessory;
  const { shirt, hair } = p;

  if (theme === "vikings") {
    // braids, beard, fur mantle, and a round shield on the back in the role's colour
    B(head, [0.07, 0.3, 0.07], [-0.2, -0.1, -0.05], hair);
    B(head, [0.07, 0.3, 0.07], [0.2, -0.1, -0.05], hair);
    if (acc === "tie" || acc === "headset" || acc === "cap" || acc === "crown") B(head, [0.3, 0.16, 0.06], [0, -0.14, 0.18], hair);
    B(body, [0.52, 0.12, 0.32], [0, 1.0, 0], "#8a7560");
    B(body, [0.5, 0.6, 0.06], [0, 0.72, -0.16], "#6e5c48");
    k.cyl(body, 0.27, 0.27, 0.05, [0, 0.78, -0.22], shirt, o({ rot: [Math.PI / 2, 0, 0], seg: 14 }));
    k.cyl(body, 0.07, 0.07, 0.06, [0, 0.78, -0.25], "#8a8f96", o({ rot: [Math.PI / 2, 0, 0], seg: 8 }));
    if (acc === "cap" || acc === "glasses") {
      // helmet
      B(head, [0.4, 0.14, 0.38], [0, 0.22, 0], "#7b8188");
      B(head, [0.04, 0.14, 0.04], [0, 0.08, 0.19], "#7b8188");
    }
    if (acc === "beanie") B(head, [0.42, 0.18, 0.4], [0, 0.23, 0], "#a89878"); // fur hood
    if (acc === "headset") k.cone(head, 0.05, 0.3, [0.24, 0.12, 0], "#e8dcc0", o({ rot: [0, 0, -0.6] })); // horn
    if (acc === "tie") B(body, [0.3, 0.05, 0.3], [0, 1.05, 0.02], "#d4a63a"); // torc
    if (acc === "crown") {
      // circlet
      B(head, [0.4, 0.05, 0.38], [0, 0.2, 0], "#d4a63a", { emissive: "#a5741a", ei: 0.4 });
      B(head, [0.06, 0.06, 0.02], [0, 0.22, 0.19], "#ff8a3d");
    }
  } else if (theme === "fantasy") {
    // tabard
    B(body, [0.3, 0.42, 0.02], [0, 0.74, 0.145], "#e9dcb8");
    B(body, [0.08, 0.42, 0.025], [0, 0.74, 0.15], shirt);
    if (p.reviewer || acc === "glasses") {
      // wizard robe and hat
      B(body, [0.5, 0.5, 0.3], [0, 0.3, 0], shirt);
      k.cone(head, 0.24, 0.55, [0, 0.5, 0], mix(shirt, "#1a1030", 0.5), o({ flat: true }));
      B(head, [0.52, 0.03, 0.5], [0, 0.24, 0], "#2a1d3a");
    } else if (acc === "cap" || acc === "headset") {
      // helm
      B(head, [0.4, 0.4, 0.38], [0, 0.04, 0], "#9aa0a8");
      B(head, [0.3, 0.04, 0.02], [0, 0.03, 0.2], "#1a1a1a");
      if (acc === "headset") B(head, [0.04, 0.2, 0.18], [0, 0.32, 0], "#9b1c1c");
    } else if (acc === "beanie") B(head, [0.42, 0.2, 0.4], [0, 0.2, -0.02], "#4a3b5a"); // hood
    else if (acc === "crown" || acc === "tie") {
      // crown and cape
      B(head, [0.36, 0.08, 0.36], [0, 0.28, 0], "#d4a63a", { emissive: "#a5741a", ei: 0.4 });
      [-0.12, 0, 0.12].forEach((x) => B(head, [0.06, 0.1, 0.06], [x, 0.36, 0.15], "#d4a63a"));
      B(body, [0.5, 0.6, 0.05], [0, 0.7, -0.16], "#9b1c1c");
    }
  } else if (theme === "renaissance") {
    // doublet belt
    B(body, [0.48, 0.06, 0.29], [0, 0.55, 0], "#3a2516");
    if (p.reviewer) {
      // academician's robe and cap
      B(body, [0.5, 0.55, 0.3], [0, 0.3, 0], mix(shirt, "#2a1a10", 0.5));
      B(head, [0.4, 0.06, 0.38], [0, 0.22, 0], "#1a1410");
      B(head, [0.3, 0.06, 0.3], [0, 0.27, 0], "#1a1410");
    } else if (acc === "beanie" || acc === "cap" || acc === "headset") {
      // beret, with a quill for the headset
      B(head, [0.46, 0.08, 0.44], [0.03, 0.23, 0], acc === "cap" ? "#1e3a5a" : "#8c2d1a");
      if (acc === "headset") B(head, [0.03, 0.22, 0.12], [-0.18, 0.34, -0.05], "#f1e6cc");
    } else if (acc === "glasses") {
      B(head, [0.4, 0.06, 0.38], [0, 0.22, 0], "#1a1410");
      B(head, [0.3, 0.06, 0.3], [0, 0.27, 0], "#1a1410");
    } else if (acc === "tie") k.cyl(body, 0.22, 0.22, 0.08, [0, 1.03, 0], "#f6efe0", o({ seg: 12 })); // ruff
    else if (acc === "crown") k.torus(head, 0.19, 0.035, [0, 0.2, 0], "#4f7a3a", o({ rot: [Math.PI / 2, 0, 0] }), [6, 14]); // laurel
  } else if (theme === "futuristic") {
    const c = p.isEm ? "#ff4fd8" : "#22d3ee";
    const lit = (col: string): Opts => ({ emissive: col, ei: 1.5 });
    B(body, [0.04, 0.5, 0.01], [0, 0.76, 0.14], c, lit(c)); // suit light stripe
    if (acc === "glasses" || acc === "cap" || acc === "none" || !acc) B(head, [0.38, 0.08, 0.04], [0, 0.03, 0.18], c, { emissive: c, ei: 1.3 }); // visor
    if (acc === "cap") B(head, [0.42, 0.24, 0.4], [0, 0.12, -0.02], "#dfe8f5");
    if (acc === "beanie") {
      // android head
      B(head, [0.4, 0.4, 0.38], [0, 0.02, 0], "#c9d4e4");
      B(head, [0.3, 0.06, 0.02], [0, 0.03, 0.2], "#ff4f6a", lit("#ff4f6a"));
    }
    if (acc === "headset") {
      // antenna
      B(head, [0.02, 0.3, 0.02], [0.17, 0.32, 0], "#dfe8f5");
      k.ico(head, 0.04, [0.17, 0.48, 0], c, o(lit(c)), 1);
    }
    if (acc === "tie") B(body, [0.5, 0.08, 0.3], [0, 1.0, 0], "#dfe8f5");
    if (acc === "crown") k.torus(head, 0.24, 0.02, [0, 0.42, 0], "#ffd34f", o({ emissive: "#ffb000", ei: 1.5, rot: [Math.PI / 2, 0, 0] }), [6, 24]); // command halo
  }
  return { body, head };
}
