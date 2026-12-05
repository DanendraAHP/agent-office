// Room decoration per theme, ported from the design's office-scene.js (buildRoom / decorRoom): Viking posts,
// shields and floor boards; Fantasy battlements and banners; Renaissance columns and marble; Futuristic neon.
import type { Room, ThemeId } from "@claude-office/shared";
import * as THREE from "three";
import { Kit } from "./kit.ts";
import { SCENE_ENV } from "./sceneEnv.ts";

export const DOOR = 1.4;
const STONE_ROOMS = new Set(["ops", "data-room", "security", "qa-lab"]);

export function buildRoomDecor(theme: ThemeId, room: Pick<Room, "id" | "kind" | "x" | "z" | "w" | "d">, floor: string): THREE.Group {
  const S = new THREE.Group();
  if (theme === "modern") return S;
  const k = new Kit();
  const env = SCENE_ENV[theme];
  const { x, z, w, d } = room;
  const H = env.wallH;
  const T_ = env.wallT;
  const top = 0.08 + H;
  const side = Math.max(0, (w - DOOR) / 2);
  const flat = { shadow: false };
  const posts: Array<[number, number]> = [
    [x, z],
    [x + w, z],
    [x, z + d],
    [x + w, z + d],
    [x + side, z + d],
    [x + w - side, z + d],
  ];

  if (theme === "vikings") {
    if (STONE_ROOMS.has(room.id)) {
      for (let i = 0; i < Math.floor(w / 1.1); i++) for (let j = 0; j < Math.floor(d / 1.1); j++) if ((i + j) % 3 === 0) k.box(S, [0.95, 0.01, 0.95], [x + 0.6 + i * 1.1, 0.085, z + 0.6 + j * 1.1], "#4a5057", flat);
    } else for (let zz = z + 0.6; zz < z + d - 0.2; zz += 0.6) k.box(S, [w - 0.2, 0.006, 0.025], [x + w / 2, 0.083, zz], "#2f2217", flat);
    posts.forEach(([px, pz]) => {
      k.box(S, [0.2, 0.95, 0.2], [px, 0.5, pz], "#3a281b");
      k.box(S, [0.26, 0.08, 0.26], [px, 0.98, pz], "#2a1c12");
    });
    const cols = ["#9c2f2f", "#2f4f7c", "#c8a046", "#3f6b4a"];
    for (let sx = x + 1.2, i = 0; sx < x + w - 0.8; sx += 2.6, i++) {
      k.cyl(S, 0.26, 0.26, 0.05, [sx, 0.5, z + 0.17], cols[(i + Math.round(x)) % 4], { rot: [Math.PI / 2, 0, 0], seg: 14 });
      k.cyl(S, 0.07, 0.07, 0.06, [sx, 0.5, z + 0.2], "#8a8f96", { rot: [Math.PI / 2, 0, 0], seg: 8 });
    }
  } else if (theme === "fantasy") {
    for (let px = x + 0.3; px < x + w - 0.1; px += 0.7) k.box(S, [0.24, 0.16, T_ + 0.02], [px, top + 0.08, z + T_ / 2], "#7d818b");
    for (let pz = z + 0.3; pz < z + d - 0.1; pz += 0.7) k.box(S, [T_ + 0.02, 0.16, 0.24], [x + T_ / 2, top + 0.08, pz], "#7d818b");
    const her = ["#1e3a8a", "#9b1c1c", "#b88a1e", "#1e3a8a"];
    for (let sx = x + 1.3, i = 0; sx < x + w - 0.8; sx += 2.8, i++) {
      k.box(S, [0.5, 0.75, 0.03], [sx, 0.5, z + T_ + 0.03], her[(i + Math.round(x)) % 4]);
      k.box(S, [0.5, 0.06, 0.035], [sx, 0.86, z + T_ + 0.03], "#d4a63a");
      k.box(S, [0.12, 0.12, 0.035], [sx, 0.5, z + T_ + 0.05], "#d4a63a");
    }
    if (room.kind === "em-office") k.box(S, [1.2, 0.012, d - 1.2], [x + w / 2, 0.085, z + d / 2 + 0.3], "#8b1e2a", flat);
  } else if (theme === "renaissance") {
    posts.forEach(([px, pz]) => {
      k.cyl(S, 0.11, 0.13, 0.85, [px, 0.5, pz], "#efe9de", { seg: 10 });
      k.box(S, [0.32, 0.08, 0.32], [px, 0.96, pz], "#e2dccf");
      k.box(S, [0.32, 0.08, 0.32], [px, 0.12, pz], "#e2dccf");
    });
    if (floor === "#e4ddd0") {
      for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) if ((i + j) % 2) k.box(S, [0.98, 0.006, 0.98], [x + i + 0.5, 0.083, z + j + 0.5], "#6f6658", flat);
    } else if (floor === "#b8693f") {
      for (let zz = z + 1; zz < z + d; zz += 1) k.box(S, [w - 0.2, 0.004, 0.025], [x + w / 2, 0.082, zz], "#8e4a2a", flat);
      for (let xx = x + 1; xx < x + w; xx += 1) k.box(S, [0.025, 0.004, d - 0.2], [xx, 0.082, z + d / 2], "#8e4a2a", flat);
    }
  } else if (theme === "futuristic") {
    const c = room.kind === "em-office" ? "#ff4fd8" : "#22d3ee";
    const o = { emissive: c, ei: 1.6, shadow: false };
    k.box(S, [w - 0.3, 0.012, 0.04], [x + w / 2, 0.09, z + 0.2], c, o);
    k.box(S, [0.04, 0.012, d - 0.3], [x + 0.2, 0.09, z + d / 2], c, o);
    k.box(S, [0.04, 0.012, d - 0.3], [x + w - 0.2, 0.09, z + d / 2], c, o);
    k.box(S, [w, 0.03, 0.03], [x + w / 2, top, z + T_ / 2], c, o);
    k.box(S, [0.03, 0.03, d], [x + T_ / 2, top, z + d / 2], c, o);
    k.box(S, [0.03, 0.03, d], [x + w - T_ / 2, top, z + d / 2], c, o);
  }
  return S;
}
