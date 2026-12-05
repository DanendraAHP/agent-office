// Themed furniture (Vikings, Fantasy, Renaissance, Futuristic), ported from the design handoff's
// office-scene.js (vikFurniture / fanFurniture / renFurniture / futFurniture). Modern stays in Furniture.tsx.
// Local frame as in Furniture.tsx: +z is the front; a desk seats its user on the -z side.
import type { FurnitureType, ThemeId } from "@claude-office/shared";
import * as THREE from "three";
import { cached, Kit, specialMat } from "./kit.ts";

const glow = (c: string, ei = 1.4) => ({ emissive: c, ei, shadow: false });

export function pine(k: Kit, g: THREE.Object3D) {
  k.cyl(g, 0.06, 0.08, 0.3, [0, 0.15, 0], "#5a3d26", { seg: 6 });
  k.cone(g, 0.34, 0.55, [0, 0.5, 0], "#2f5d45");
  k.cone(g, 0.25, 0.45, [0, 0.82, 0], "#3a6e52");
  k.cone(g, 0.1, 0.16, [0, 1.08, 0], "#e8eef3");
}

function vikings(k: Kit, g: THREE.Group, type: FurnitureType, color?: string) {
  const OAK = "#6b4a2f", OAK_D = "#4a3322", OAK_M = "#5a3d26", IRON = "#3a3d42", STONE = "#6b737c", EMBER = "#ff8a3d", FUR = "#cbbfa6";
  const rune = { emissive: "#ff6a1a", ei: 1.1, shadow: false };
  switch (type) {
    case "desk": // carved workbench and a glowing rune tablet
      k.box(g, [1.6, 0.1, 0.8], [0, 0.7, 0], OAK);
      [-0.64, 0.64].forEach((x) => k.box(g, [0.16, 0.66, 0.62], [x, 0.33, 0], OAK_D));
      k.box(g, [0.62, 0.5, 0.08], [0, 1.02, 0.22], "#5d6670");
      [-0.16, 0, 0.16].forEach((x, i) => k.box(g, [0.05, 0.22 + i * 0.06, 0.01], [x, 1.0, 0.175], EMBER, rune));
      k.box(g, [0.42, 0.035, 0.01], [0, 1.18, 0.175], EMBER, rune);
      k.cyl(g, 0.05, 0.05, 0.12, [0.55, 0.81, -0.15], "#b08d57", { seg: 8 });
      k.cyl(g, 0.22, 0.24, 0.42, [0, 0.21, -1.1], OAK_M, { seg: 10 });
      k.box(g, [0.46, 0.04, 0.46], [0, 0.44, -1.1], FUR);
      break;
    case "plant":
      pine(k, g);
      break;
    case "sofa": // fur-covered bench
      k.box(g, [1.8, 0.34, 0.6], [0, 0.19, 0], OAK_M);
      k.box(g, [1.7, 0.12, 0.64], [0, 0.42, 0], color ?? FUR);
      k.box(g, [1.7, 0.42, 0.12], [0, 0.6, -0.28], "#a89878");
      break;
    case "meeting-table": // long feast table
      k.box(g, [2.6, 0.1, 1.0], [0, 0.72, 0], OAK);
      [-1.0, 1.0].forEach((x) => k.box(g, [0.16, 0.68, 0.8], [x, 0.34, 0], OAK_D));
      [-0.8, 0.8].forEach((zz) => {
        k.box(g, [2.4, 0.1, 0.34], [0, 0.42, zz], OAK_M);
        [-0.9, 0.9].forEach((x) => k.box(g, [0.1, 0.38, 0.28], [x, 0.19, zz], OAK_D));
      });
      [[-0.8, 0.2], [-0.2, -0.25], [0.5, 0.25], [0.9, -0.2]].forEach(([x, zz]) => k.cyl(g, 0.05, 0.04, 0.14, [x, 0.84, zz], "#b08d57", { seg: 8 }));
      k.cyl(g, 0.22, 0.22, 0.03, [0.1, 0.78, 0], "#8a8f96", { seg: 12 });
      k.ico(g, 0.14, [0.1, 0.88, 0], "#8a4b2a");
      break;
    case "whiteboard": // standing runestone
      k.box(g, [0.85, 1.5, 0.3], [0, 0.75, 0], STONE);
      k.box(g, [0.6, 0.35, 0.28], [0, 1.65, 0], STONE);
      k.box(g, [0.05, 1.1, 0.01], [-0.25, 0.95, 0.155], EMBER, { ...rune, ei: 0.9 });
      k.box(g, [0.05, 1.1, 0.01], [0.25, 0.95, 0.155], EMBER, { ...rune, ei: 0.9 });
      [0.6, 0.9, 1.2].forEach((y) => k.box(g, [0.3, 0.04, 0.01], [0, y, 0.155], EMBER, { ...rune, ei: 0.9 }));
      break;
    case "coffee-machine": // mead barrels
      [[-0.35, 0], [0.25, 0]].forEach(([x, zz]) => {
        k.cyl(g, 0.24, 0.24, 0.62, [x, 0.31, zz], "#7a5233", { seg: 12 });
        [0.12, 0.5].forEach((y) => k.cyl(g, 0.25, 0.25, 0.04, [x, y, zz], IRON, { seg: 12 }));
      });
      k.cyl(g, 0.2, 0.2, 0.5, [-0.05, 0.86, 0], "#7a5233", { rot: [0, 0, Math.PI / 2], seg: 12 });
      k.cone(g, 0.05, 0.22, [0.25, 0.73, 0.05], "#e8dcc0");
      break;
    case "bookshelf": // saga scroll rack
      k.box(g, [1.6, 1.8, 0.4], [0, 0.9, 0], OAK_M);
      [0.45, 0.95, 1.45].forEach((y) =>
        [-0.5, 0, 0.5].forEach((x, i) => {
          k.cyl(g, 0.07, 0.07, 0.38, [x, y, 0.16], i === 1 ? "#d9c9a3" : "#e8dcc0", { rot: [0, 0, Math.PI / 2], seg: 8 });
          k.cyl(g, 0.07, 0.07, 0.38, [x, y + 0.15, 0.16], "#cdbb92", { rot: [0, 0, Math.PI / 2], seg: 8 });
        }),
      );
      break;
    case "rug": // bear pelt
      k.box(g, [2.1, 0.025, 1.3], [0, 0.012, 0], color ?? "#5a3a24", { shadow: false });
      k.box(g, [0.5, 0.1, 0.42], [1.25, 0.05, 0], "#4a2e1c");
      [[-0.9, 0.75], [-0.9, -0.75], [0.8, 0.75], [0.8, -0.75]].forEach(([x, zz]) => k.box(g, [0.3, 0.02, 0.3], [x, 0.012, zz], "#5a3a24", { shadow: false }));
      break;
    case "lamp": {
      // iron brazier
      k.cyl(g, 0.04, 0.06, 0.85, [0, 0.43, 0], IRON, { seg: 6 });
      k.cyl(g, 0.3, 0.16, 0.2, [0, 0.95, 0], "#2b2b2b", { seg: 10 });
      const fl = k.cone(g, 0.2, 0.42, [0, 1.25, 0], "#ffb066", { emissive: "#ff6a1a", ei: 1.4, shadow: false });
      k.light(g, "#ff8a3d", 6, 7, [0, 1.4, 0], fl);
      break;
    }
    case "server-rack": // forge and anvil
      k.box(g, [0.8, 0.7, 0.9], [0, 0.35, 0], "#4d5259");
      k.box(g, [0.62, 0.05, 0.7], [0, 0.72, 0], "#ff5a1a", { emissive: "#ff4a10", ei: 1.3, shadow: false });
      k.box(g, [0.38, 1.3, 0.38], [0, 1.2, -0.25], "#3e4247");
      k.box(g, [0.2, 0.32, 0.2], [0, 0.16, 0.75], "#2a2d31");
      k.box(g, [0.5, 0.12, 0.22], [0, 0.38, 0.75], "#2a2d31");
      break;
    case "water-cooler": // water barrel
      k.cyl(g, 0.22, 0.2, 0.7, [0, 0.35, 0], OAK, { seg: 12 });
      k.cyl(g, 0.2, 0.2, 0.02, [0, 0.7, 0], "#5b8fb0", { seg: 12 });
      k.cyl(g, 0.23, 0.23, 0.04, [0, 0.5, 0], IRON, { seg: 12 });
      break;
    case "arcade": // hnefatafl board
      k.box(g, [0.75, 0.58, 0.75], [0, 0.29, 0], OAK_M);
      k.box(g, [0.66, 0.04, 0.66], [0, 0.6, 0], "#c8a46a");
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i * j === 0 && !(i === 0 && j === 0)) k.cyl(g, 0.035, 0.035, 0.08, [i * 0.12, 0.66, j * 0.12], Math.abs(i + j) > 1 ? "#2a2a2a" : "#e8e2d0", { seg: 6 });
      k.cyl(g, 0.045, 0.045, 0.12, [0, 0.68, 0], "#d4a63a", { seg: 6 });
      break;
  }
}

function fantasy(k: Kit, g: THREE.Group, type: FurnitureType, x: number, color?: string) {
  const OAK = "#6d4c2f", OAK_D = "#4a3322", STONE = "#7a7e88", GOLD = "#d4a63a", CRIM = "#9b1c1c", ROY = "#1e3a8a";
  switch (type) {
    case "desk": // oak table and a crystal ball
      k.box(g, [1.6, 0.1, 0.8], [0, 0.7, 0], OAK);
      [-0.66, 0.66].forEach((xx) => [-0.3, 0.3].forEach((zz) => k.box(g, [0.1, 0.66, 0.1], [xx, 0.33, zz], OAK_D)));
      k.cyl(g, 0.09, 0.13, 0.1, [0, 0.8, 0.15], GOLD, { seg: 8 });
      k.ico(g, 0.2, [0, 1.02, 0.15], "#9ad8ff", { emissive: "#7c5cff", ei: 0.9 });
      k.cyl(g, 0.03, 0.03, 0.16, [0.6, 0.83, -0.2], "#f5ead0", { seg: 6 });
      k.cone(g, 0.03, 0.07, [0.6, 0.95, -0.2], "#ffcf6a", { emissive: "#ffb030", ei: 1.5 });
      k.box(g, [0.5, 0.06, 0.5], [0, 0.46, -1.1], OAK_D);
      k.box(g, [0.5, 0.9, 0.08], [0, 0.9, -1.34], OAK_D);
      k.box(g, [0.46, 0.05, 0.46], [0, 0.5, -1.1], CRIM);
      break;
    case "plant": // banner
      k.cyl(g, 0.03, 0.03, 1.4, [0, 0.7, 0], "#3a2a1a", { seg: 6 });
      k.box(g, [0.36, 0.55, 0.02], [0.2, 1.1, 0], [ROY, CRIM][Math.abs(Math.round(x)) % 2]);
      k.box(g, [0.36, 0.06, 0.025], [0.2, 0.86, 0], GOLD);
      k.ico(g, 0.05, [0, 1.42, 0], GOLD);
      break;
    case "sofa":
      k.box(g, [1.8, 0.38, 0.55], [0, 0.21, 0], OAK);
      k.box(g, [1.7, 0.08, 0.5], [0, 0.44, 0], color ?? CRIM);
      k.box(g, [1.8, 0.5, 0.1], [0, 0.6, -0.25], OAK_D);
      break;
    case "meeting-table": // round table
      k.cyl(g, 1.0, 1.0, 0.1, [0, 0.72, 0], OAK, { seg: 20 });
      k.cyl(g, 0.2, 0.3, 0.68, [0, 0.34, 0], OAK_D, { seg: 10 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        k.box(g, [0.38, 0.5, 0.38], [Math.cos(a) * 1.3, 0.25, Math.sin(a) * 1.3], OAK_D);
      }
      k.cyl(g, 0.25, 0.25, 0.02, [0, 0.78, 0], GOLD, { seg: 16 });
      break;
    case "whiteboard": // tapestry
      k.box(g, [1.5, 1.0, 0.05], [0, 1.25, 0], ROY);
      k.box(g, [1.6, 0.06, 0.07], [0, 1.78, 0], GOLD);
      k.box(g, [0.5, 0.5, 0.01], [0, 1.25, 0.03], "#e9dcb8");
      k.box(g, [0.06, 1.9, 0.06], [-0.75, 0.95, 0], OAK_D);
      k.box(g, [0.06, 1.9, 0.06], [0.75, 0.95, 0], OAK_D);
      break;
    case "coffee-machine": // tavern bar
      k.box(g, [1.3, 0.85, 0.6], [0, 0.43, 0], OAK);
      [-0.35, 0.05, 0.45].forEach((xx) => k.cyl(g, 0.16, 0.16, 0.36, [xx, 1.05, 0], "#7a5233", { rot: [Math.PI / 2, 0, 0], seg: 10 }));
      k.cyl(g, 0.06, 0.05, 0.12, [0.35, 0.91, 0.18], "#8a8f96", { seg: 8 });
      break;
    case "bookshelf": {
      // spellbooks, some of them glowing
      const BC = ["#4c1d95", "#0f766e", "#7f1d1d", "#a16207", "#1e3a8a"];
      k.box(g, [1.6, 2.0, 0.4], [0, 1.0, 0], "#4a3322");
      [0.45, 0.95, 1.45].forEach((y, row) => {
        for (let i = 0; i < 7; i++) {
          const lit = (i + row) % 6 === 0;
          k.box(g, [0.15, 0.34, 0.3], [-0.6 + i * 0.2, y + 0.17, 0.06], lit ? "#a78bfa" : BC[(i + row) % 5], lit ? { emissive: "#7c3aed", ei: 0.8 } : {});
        }
      });
      break;
    }
    case "rug":
      k.box(g, [2.4, 0.02, 1.6], [0, 0.01, 0], GOLD, { shadow: false });
      k.box(g, [2.2, 0.022, 1.4], [0, 0.012, 0], color ?? CRIM, { shadow: false });
      break;
    case "lamp": {
      // candelabra
      k.cyl(g, 0.16, 0.2, 0.08, [0, 0.1, 0], GOLD, { seg: 8 });
      k.cyl(g, 0.03, 0.03, 1.3, [0, 0.75, 0], GOLD, { seg: 6 });
      k.box(g, [0.6, 0.04, 0.04], [0, 1.4, 0], GOLD);
      let last: THREE.Mesh | undefined;
      [-0.28, 0, 0.28].forEach((xx) => {
        k.cyl(g, 0.03, 0.03, 0.14, [xx, 1.5, 0], "#f5ead0", { seg: 6 });
        last = k.cone(g, 0.035, 0.09, [xx, 1.62, 0], "#ffcf6a", { emissive: "#ffb030", ei: 1.6, shadow: false });
      });
      k.light(g, "#ffb050", 5, 6, [0, 1.6, 0], last);
      break;
    }
    case "server-rack": // potion shelf
      k.box(g, [0.75, 1.7, 0.45], [0, 0.85, 0], OAK_D);
      [0.5, 0.95, 1.4].forEach((y, r) =>
        [-0.2, 0, 0.2].forEach((xx, i) => {
          const c = ["#22c55e", "#a855f7", "#06b6d4", "#ef4444"][(i + r) % 4];
          k.ico(g, 0.08, [xx, y + 0.08, 0.26], c, { emissive: c, ei: 0.9 });
        }),
      );
      break;
    case "water-cooler": // stone well
      k.box(g, [0.36, 0.5, 0.24], [0, 0.85, 0], STONE);
      k.box(g, [0.3, 0.26, 0.28], [0, 1.25, 0], STONE);
      k.box(g, [0.06, 0.6, 0.06], [0, 0.3, 0], OAK_D);
      k.box(g, [0.5, 0.08, 0.3], [0, 0.04, 0], OAK_D);
      break;
    case "arcade": // chess table
      k.box(g, [0.75, 0.6, 0.75], [0, 0.3, 0], OAK);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) k.box(g, [0.15, 0.02, 0.15], [-0.24 + i * 0.16, 0.61, -0.24 + j * 0.16], (i + j) % 2 ? "#e9dcb8" : "#2a1d12");
      break;
  }
}

function renaissance(k: Kit, g: THREE.Group, type: FurnitureType, color?: string) {
  const WAL = "#6a4527", WAL_D = "#4b2f1a", MARB = "#efe9de", TERRA = "#b8693f", OCH = "#c9973f", BRZ = "#8a6a2f";
  const tilt: { rot: [number, number, number] } = { rot: [0.15, 0, 0] };
  switch (type) {
    case "desk": // drafting table and easel
      k.box(g, [1.5, 0.08, 0.8], [0, 0.72, 0], WAL, { rot: [-0.18, 0, 0] });
      [-0.65, 0.65].forEach((x) => k.box(g, [0.08, 0.7, 0.7], [x, 0.35, 0], WAL_D));
      k.box(g, [0.05, 0.9, 0.05], [-0.2, 0.95, 0.25], WAL_D, tilt);
      k.box(g, [0.05, 0.9, 0.05], [0.2, 0.95, 0.25], WAL_D, tilt);
      k.box(g, [0.62, 0.44, 0.03], [0, 1.15, 0.22], "#f1e6cc", tilt);
      ([["#8c2d1a", -0.12, 1.2], ["#2f6b5a", 0.1, 1.08], ["#c9973f", 0.0, 1.28]] as const).forEach(([c, x, y]) => k.box(g, [0.2, 0.06, 0.01], [x, y, 0.2], c, { ...tilt, shadow: false }));
      k.cyl(g, 0.22, 0.2, 0.42, [0, 0.21, -1.1], WAL_D, { seg: 10 });
      k.cyl(g, 0.22, 0.22, 0.06, [0, 0.45, -1.1], "#8c2d1a", { seg: 10 });
      break;
    case "plant": // cypress in terracotta
      k.cyl(g, 0.2, 0.14, 0.34, [0, 0.17, 0], TERRA, { seg: 10 });
      k.cone(g, 0.18, 1.2, [0, 0.95, 0], "#3f5a34");
      break;
    case "sofa":
      k.box(g, [1.7, 0.5, 0.55], [0, 0.25, 0], WAL);
      k.box(g, [1.75, 0.06, 0.6], [0, 0.52, 0], WAL_D);
      k.box(g, [1.5, 0.08, 0.45], [0, 0.58, 0], color ?? "#2f6b5a");
      break;
    case "meeting-table":
      k.box(g, [2.6, 0.1, 1.1], [0, 0.72, 0], WAL);
      [-1.1, 1.1].forEach((x) => k.box(g, [0.14, 0.68, 0.9], [x, 0.34, 0], WAL_D));
      [-0.7, 0, 0.7].forEach((x) => {
        k.box(g, [0.4, 0.45, 0.4], [x, 0.23, 0.85], WAL_D);
        k.box(g, [0.4, 0.45, 0.4], [x, 0.23, -0.85], WAL_D);
      });
      k.box(g, [0.4, 0.08, 0.3], [-0.5, 0.81, 0.1], "#8c2d1a");
      k.box(g, [0.35, 0.06, 0.28], [0.4, 0.8, -0.1], "#f1e6cc");
      break;
    case "whiteboard": // large easel
      k.box(g, [0.06, 1.9, 0.06], [-0.5, 0.95, -0.15], WAL_D, tilt);
      k.box(g, [0.06, 1.9, 0.06], [0.5, 0.95, -0.15], WAL_D, tilt);
      k.box(g, [0.06, 1.9, 0.06], [0, 0.9, -0.5], WAL_D, { rot: [-0.3, 0, 0] });
      k.box(g, [1.3, 0.95, 0.04], [0, 1.3, -0.05], "#f1e6cc", tilt);
      [[0.6, 1.5], [0.3, 1.3], [0.45, 1.12]].forEach(([wd, y], i) => k.box(g, [wd, 0.025, 0.01], [-0.2 + i * 0.12, y, 0.0], "#6b4a2b", { ...tilt, shadow: false }));
      break;
    case "coffee-machine": // amphorae on a sideboard
      k.box(g, [1.2, 0.8, 0.55], [0, 0.4, 0], WAL);
      k.cyl(g, 0.12, 0.08, 0.45, [-0.3, 1.02, 0], TERRA, { seg: 10 });
      k.cyl(g, 0.1, 0.07, 0.38, [0.05, 0.99, 0], TERRA, { seg: 10 });
      k.cyl(g, 0.06, 0.06, 0.18, [0.35, 0.89, 0], "#2f6b5a", { seg: 8 });
      break;
    case "bookshelf": {
      const BC = ["#7a3b1e", "#8c2d1a", "#e8dcc0", "#5a3d26", "#2f6b5a"];
      k.box(g, [1.6, 2.0, 0.4], [0, 1.0, 0], WAL_D);
      [0.45, 0.95, 1.45].forEach((y, row) => {
        for (let i = 0; i < 6; i++) k.box(g, [0.2, 0.36, 0.3], [-0.55 + i * 0.22, y + 0.18, 0.06], BC[(i + row * 2) % 5]);
      });
      break;
    }
    case "rug":
      k.box(g, [2.4, 0.02, 1.6], [0, 0.01, 0], OCH, { shadow: false });
      k.box(g, [2.1, 0.022, 1.3], [0, 0.012, 0], color ?? "#8c2d1a", { shadow: false });
      k.box(g, [0.6, 0.024, 0.6], [0, 0.014, 0], "#1e3a5a", { shadow: false, rot: [0, Math.PI / 4, 0] });
      break;
    case "lamp": {
      // oil lamp on a bronze stand
      k.cyl(g, 0.14, 0.18, 0.1, [0, 0.12, 0], BRZ, { seg: 8 });
      k.cyl(g, 0.025, 0.03, 1.4, [0, 0.85, 0], BRZ, { seg: 6 });
      k.cyl(g, 0.12, 0.05, 0.1, [0, 1.58, 0], BRZ, { seg: 8 });
      const f = k.cone(g, 0.05, 0.14, [0, 1.72, 0], "#ffcf6a", { emissive: "#ffb030", ei: 1.4, shadow: false });
      k.light(g, "#ffb060", 4, 6, [0, 1.7, 0], f);
      break;
    }
    case "server-rack": {
      // turning gear machine
      k.box(g, [0.08, 1.4, 0.08], [-0.35, 0.7, 0], WAL_D);
      k.box(g, [0.08, 1.4, 0.08], [0.35, 0.7, 0], WAL_D);
      k.box(g, [0.8, 0.08, 0.08], [0, 1.4, 0], WAL_D);
      k.box(g, [0.8, 0.08, 0.6], [0, 0.08, 0], WAL_D);
      ([[0, 1.0, 0.3], [0.2, 0.6, 0.2], [-0.18, 0.55, 0.16]] as const).forEach(([x, y, r], i) => {
        const gear = new THREE.Group();
        gear.position.set(x, y, 0.05);
        k.cyl(gear, r, r, 0.05, [0, 0, 0], BRZ, { rot: [Math.PI / 2, 0, 0], seg: 10 });
        for (let t = 0; t < 8; t++) {
          const a = (t / 8) * Math.PI * 2;
          k.box(gear, [0.05, 0.05, 0.05], [Math.cos(a) * (r + 0.02), Math.sin(a) * (r + 0.02), 0], BRZ);
        }
        g.add(gear);
        k.spinners.push({ o: gear, s: (i % 2 ? -1 : 1) * (0.8 / r) * 0.3 });
      });
      break;
    }
    case "water-cooler": // marble fountain
      k.cyl(g, 0.4, 0.45, 0.3, [0, 0.15, 0], MARB, { seg: 14 });
      k.cyl(g, 0.34, 0.34, 0.02, [0, 0.3, 0], "#6fa8c8", { seg: 14 });
      k.cyl(g, 0.06, 0.08, 0.6, [0, 0.6, 0], MARB, { seg: 8 });
      k.cyl(g, 0.16, 0.12, 0.08, [0, 0.92, 0], MARB, { seg: 10 });
      break;
    case "arcade": // globe
      k.cyl(g, 0.05, 0.12, 0.8, [0, 0.4, 0], WAL_D, { seg: 6 });
      k.box(g, [0.04, 0.6, 0.04], [0, 1.05, 0], BRZ, { rot: [0, 0, 0.4] });
      k.ico(g, 0.3, [0, 1.1, 0], "#3f6f8f", {}, 1);
      k.ico(g, 0.12, [0.16, 1.2, 0.18], OCH);
      break;
  }
}

function futuristic(k: Kit, g: THREE.Group, type: FurnitureType, color?: string) {
  const WHITE = "#dfe8f5", DARK = "#151b2e", CY = "#22d3ee", MAG = "#ff4fd8", LIME = "#a3ff4f";
  const glass = specialMat("glass-top", () => new THREE.MeshStandardMaterial({ color: "#9ad8ff", transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.3 }));
  switch (type) {
    case "desk": // glass desk and a hologram screen
      k.box(g, [1.6, 0.05, 0.8], [0, 0.72, 0], "#9ad8ff", { material: glass });
      k.box(g, [1.6, 0.02, 0.02], [0, 0.745, 0.4], CY, glow(CY));
      k.box(g, [0.1, 0.7, 0.6], [0, 0.35, 0], DARK);
      k.screen(g, 0.8, 0.45, [0, 1.12, 0.2], "#5fe9ff", 0.55);
      k.box(g, [0.8, 0.015, 0.01], [0, 0.9, 0.2], CY, glow(CY));
      k.box(g, [0.3, 0.012, 0.01], [-0.15, 1.2, 0.195], "#ffffff", glow("#ffffff", 0.8));
      k.box(g, [0.45, 0.012, 0.01], [0.05, 1.08, 0.195], "#ffffff", glow("#ffffff", 0.8));
      k.box(g, [0.55, 0.1, 0.5], [0, 0.48, -1.1], WHITE);
      k.box(g, [0.55, 0.6, 0.1], [0, 0.8, -1.35], WHITE);
      k.box(g, [0.56, 0.02, 0.02], [0, 1.1, -1.35], MAG, glow(MAG));
      k.cyl(g, 0.05, 0.12, 0.42, [0, 0.21, -1.1], DARK, { seg: 8 });
      break;
    case "plant": // hydroponic tube
      k.box(g, [0.4, 0.3, 0.4], [0, 0.15, 0], WHITE);
      k.cyl(g, 0.15, 0.15, 0.7, [0, 0.65, 0], "#9ad8ff", { material: glass });
      k.ico(g, 0.1, [0, 0.55, 0], "#4ade80", { emissive: LIME, ei: 0.6 });
      k.ico(g, 0.09, [0.02, 0.75, 0.03], "#4ade80", { emissive: LIME, ei: 0.6 });
      k.box(g, [0.42, 0.02, 0.42], [0, 1.0, 0], LIME, glow(LIME));
      break;
    case "sofa":
      k.box(g, [1.8, 0.35, 0.8], [0, 0.22, 0], color ?? WHITE);
      k.box(g, [1.8, 0.4, 0.2], [0, 0.55, -0.3], color ?? WHITE);
      k.box(g, [1.8, 0.02, 0.02], [0, 0.05, 0.41], MAG, glow(MAG));
      break;
    case "meeting-table": {
      // holo table with a spinning icosahedron
      k.cyl(g, 0.9, 0.9, 0.08, [0, 0.72, 0], DARK, { seg: 24 });
      k.cyl(g, 0.3, 0.4, 0.68, [0, 0.34, 0], DARK, { seg: 12 });
      k.torus(g, 0.88, 0.02, [0, 0.77, 0], CY, { ...glow(CY), rot: [Math.PI / 2, 0, 0] }, [6, 32]);
      const holo = k.add(g, new THREE.Mesh(cached("ico-wire|0.28", () => new THREE.IcosahedronGeometry(0.28, 0)), specialMat("holo-wire", () => new THREE.MeshBasicMaterial({ color: CY, wireframe: true, transparent: true, opacity: 0.8 }))), [0, 1.25, 0]);
      k.spinners.push({ o: holo, s: 0.6, axis: "y" });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        k.box(g, [0.36, 0.45, 0.36], [Math.cos(a) * 1.25, 0.23, Math.sin(a) * 1.25], WHITE);
      }
      break;
    }
    case "whiteboard": // glass board
      k.screen(g, 1.5, 0.9, [0, 1.35, 0], "#5fe9ff", 0.35);
      k.box(g, [1.52, 0.02, 0.02], [0, 0.9, 0], CY, glow(CY));
      k.box(g, [1.52, 0.02, 0.02], [0, 1.8, 0], CY, glow(CY));
      k.box(g, [0.5, 0.06, 0.3], [0, 0.03, 0], DARK);
      k.box(g, [0.04, 0.85, 0.04], [0, 0.45, 0], DARK);
      break;
    case "coffee-machine":
      k.box(g, [1.2, 0.9, 0.6], [0, 0.45, 0], WHITE);
      k.box(g, [0.4, 0.5, 0.35], [-0.25, 1.15, 0], DARK);
      k.box(g, [0.3, 0.06, 0.01], [-0.25, 1.25, 0.18], LIME, glow(LIME));
      k.box(g, [1.2, 0.02, 0.02], [0, 0.88, 0.3], LIME, glow(LIME));
      break;
    case "bookshelf": // archive core
      k.box(g, [1.6, 2.0, 0.4], [0, 1.0, 0], DARK);
      [0.4, 0.75, 1.1, 1.45, 1.8].forEach((y, i) => k.box(g, [1.4, 0.04, 0.01], [0, y, 0.205], i % 2 ? MAG : CY, glow(i % 2 ? MAG : CY, 1.2)));
      break;
    case "rug": // floor rings
      k.ring(g, 0.8, 0.86, [0, 0.015, 0], color ?? CY, glow(color ?? CY, 1.2));
      k.ring(g, 0.5, 0.52, [0, 0.015, 0], MAG, glow(MAG, 1.2));
      break;
    case "lamp": // light pillar
      k.cyl(g, 0.12, 0.14, 0.06, [0, 0.05, 0], DARK, { seg: 10 });
      k.cyl(g, 0.05, 0.05, 1.8, [0, 0.95, 0], CY, { ...glow(CY, 2), seg: 12 });
      k.light(g, "#5fe9ff", 4, 6, [0, 1.2, 0]);
      break;
    case "server-rack": // server core
      k.cyl(g, 0.38, 0.38, 1.9, [0, 0.95, 0], DARK, { seg: 12 });
      [0.4, 0.8, 1.2, 1.6].forEach((y) => k.cyl(g, 0.39, 0.39, 0.04, [0, y, 0], MAG, { ...glow(MAG, 1.4), seg: 12 }));
      break;
    case "water-cooler": {
      // hovering drone
      const d = new THREE.Group();
      d.position.y = 1.2;
      k.box(d, [0.3, 0.1, 0.3], [0, 0, 0], WHITE);
      [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].forEach(([x, zz]) => k.cyl(d, 0.09, 0.09, 0.02, [x, 0.04, zz], CY, glow(CY)));
      g.add(d);
      k.spinners.push({ o: d, bob: 1.2 });
      break;
    }
    case "arcade": {
      // VR ring
      k.torus(g, 0.45, 0.04, [0, 1.0, 0], WHITE, {}, [8, 24]);
      const r2 = k.torus(g, 0.45, 0.012, [0, 1.0, 0], MAG, { ...glow(MAG), rot: [0, Math.PI / 2, 0] }, [6, 24]);
      k.spinners.push({ o: r2, s: 0.8, axis: "y" });
      k.cyl(g, 0.5, 0.5, 0.04, [0, 0.02, 0], DARK, { seg: 16 });
      break;
    }
  }
}

export interface ThemedPiece {
  group: THREE.Group;
  kit: Kit;
}

/** The piece of furniture for a theme other than Modern. `x` picks the banner colour in Fantasy; `color` is the EM's sofa or rug colour. */
export function buildFurniture(theme: Exclude<ThemeId, "modern">, type: FurnitureType, x = 0, color?: string): ThemedPiece {
  const k = new Kit();
  const g = new THREE.Group();
  if (theme === "vikings") vikings(k, g, type, color);
  else if (theme === "fantasy") fantasy(k, g, type, x, color);
  else if (theme === "renaissance") renaissance(k, g, type, color);
  else futuristic(k, g, type, color);
  return { group: g, kit: k };
}
