// The 3D surroundings of each theme: background, lights, ground, walls, floor colours of the default rooms,
// and the status shades of the rings. Ported from the design handoff's office-scene.js (THEMES). Pure.
import { createDefaultLayout, type Layout, type Room, type ThemeId } from "@claude-office/shared";

export type RingStatus = "working" | "reviewing" | "waiting" | "idle" | "absent";

export interface SceneEnv {
  bg: string;
  ground: string;
  /** A raised base under the whole office (themes with open ground around it). */
  slab?: string;
  wall: string;
  wallH: number;
  wallT: number;
  hemi: [string, string, number];
  sun: [string, number];
  /** Glass walls with lit edges (Futuristic). */
  glass?: boolean;
  /** A grid on the ground (Futuristic). */
  grid?: boolean;
  /** Falling snow when ambient effects are on (Vikings). */
  snow?: boolean;
  /** Trees around the office. */
  edge?: "pine" | "oak" | "cypress";
  /** Open ground far beyond the office instead of a tight base. */
  wide?: boolean;
  status: Record<RingStatus, string>;
  pants: string;
  /** Floor colours of the default layout's rooms, by id. */
  floors?: Record<string, string>;
}

export const SCENE_ENV: Record<ThemeId, SceneEnv> = {
  modern: {
    bg: "#141920",
    ground: "#10151b",
    wall: "#3d4757",
    wallH: 0.5,
    wallT: 0.1,
    hemi: ["#dbeafe", "#1e293b", 1.6],
    sun: ["#ffffff", 2.4],
    status: { working: "#4ade80", reviewing: "#facc15", waiting: "#fb923c", idle: "#9ca3af", absent: "#475569" },
    pants: "#334155",
  },
  vikings: {
    bg: "#0b1118",
    ground: "#76838f",
    slab: "#2a2119",
    wall: "#4a3424",
    wallH: 0.55,
    wallT: 0.14,
    hemi: ["#b8c9dc", "#1a1410", 1.25],
    sun: ["#d6e4ff", 2.0],
    snow: true,
    edge: "pine",
    wide: true,
    status: { working: "#7fd17a", reviewing: "#e8c14a", waiting: "#ff8a3d", idle: "#a3a9ae", absent: "#5c544b" },
    pants: "#4a3b2c",
    floors: { ops: "#3d4349", "be-room": "#4b3a2a", "em-office": "#5e3b22", "tech-lead": "#4e3a28", "spec-desk": "#4e3a28", "fe-room": "#4b3a2a", "data-room": "#3b4248", "review-room": "#4e3a28", security: "#40454b", "qa-lab": "#43403a", library: "#3e4436", "hot-desks": "#4b3a2a", pantry: "#5a4029" },
  },
  fantasy: {
    bg: "#0d0f17",
    ground: "#2c3a2a",
    slab: "#3b3d44",
    wall: "#6e727c",
    wallH: 0.6,
    wallT: 0.16,
    hemi: ["#c9d2ff", "#1a1520", 1.3],
    sun: ["#ffe9c4", 2.1],
    edge: "oak",
    wide: true,
    status: { working: "#5fcf7a", reviewing: "#f0c64a", waiting: "#ff9a3c", idle: "#a8a8b3", absent: "#55566a" },
    pants: "#3a3a44",
    floors: { ops: "#4a4d55", "be-room": "#4a4640", "em-office": "#3a2a3e", "tech-lead": "#4a4d55", "spec-desk": "#4b4436", "fe-room": "#4b4436", "data-room": "#353a48", "review-room": "#4a4d55", security: "#4a4d55", "qa-lab": "#3a3c42", library: "#3a3550", "hot-desks": "#4b4436", pantry: "#5a4029" },
  },
  renaissance: {
    bg: "#e9dfc9",
    ground: "#cdb58a",
    slab: "#a98a5c",
    wall: "#d6ad72",
    wallH: 0.55,
    wallT: 0.1,
    hemi: ["#fff4e0", "#8a6a48", 1.7],
    sun: ["#fff1d6", 2.3],
    edge: "cypress",
    wide: true,
    status: { working: "#2f8a3f", reviewing: "#b98a0a", waiting: "#d9580f", idle: "#7f7568", absent: "#b9ad97" },
    pants: "#6b3a2a",
    floors: { ops: "#9aa39a", "be-room": "#8a6040", "em-office": "#e4ddd0", "tech-lead": "#b8693f", "spec-desk": "#b8693f", "fe-room": "#b8693f", "data-room": "#8a6040", "review-room": "#e4ddd0", security: "#8a6040", "qa-lab": "#b8693f", library: "#8a6040", "hot-desks": "#b8693f", pantry: "#d8c6a0" },
  },
  futuristic: {
    bg: "#05070f",
    ground: "#070b18",
    wall: "#7fd8ff",
    wallH: 0.45,
    wallT: 0.1,
    hemi: ["#a8c0ff", "#140a24", 1.5],
    sun: ["#cfe0ff", 1.8],
    glass: true,
    grid: true,
    wide: true,
    status: { working: "#3dffa2", reviewing: "#ffe14d", waiting: "#ff8a2a", idle: "#8b9bb4", absent: "#3a4660" },
    pants: "#1b2238",
    floors: { ops: "#121a2e", "be-room": "#0f1730", "em-office": "#1a1033", "tech-lead": "#0f1730", "spec-desk": "#0f1730", "fe-room": "#101a36", "data-room": "#120f30", "review-room": "#0f1730", security: "#1a0f22", "qa-lab": "#0f1730", library: "#0e1a2a", "hot-desks": "#0f1730", pantry: "#0d2020" },
  },
};

const DEFAULT = createDefaultLayout();
const DEFAULT_FLOORS = new Map(DEFAULT.rooms.map((r) => [r.id, r.floorColor.toLowerCase()]));
const DEFAULT_WALLS = new Map(DEFAULT.rooms.map((r) => [r.id, r.wallColor?.toLowerCase()]));

/** A default room takes the theme's floor colour, unless the EM picked another colour for it in the editor. */
export function roomFloor(room: Pick<Room, "id" | "floorColor">, theme: ThemeId): string {
  const themed = SCENE_ENV[theme].floors?.[room.id];
  if (!themed) return room.floorColor;
  return DEFAULT_FLOORS.get(room.id) === room.floorColor.toLowerCase() ? themed : room.floorColor;
}

/** Walls take the theme's colour unless the EM picked one for this room. */
export function roomWall(room: Pick<Room, "id" | "wallColor">, theme: ThemeId): string {
  const own = room.wallColor?.toLowerCase();
  if (!own || own === DEFAULT_WALLS.get(room.id)) return SCENE_ENV[theme].wall;
  return room.wallColor!;
}

// Trees around the default office (31 × 22), from the design.
const EDGE: Array<[number, number]> = [
  [-3, 4],
  [-4, 15],
  [34, 3],
  [35, 12],
  [33.5, 20],
  [8, -3.5],
  [22, -4],
  [-2.5, 24],
  [14, 25.5],
  [27, 25],
];

/** The design's tree spots, moved with the office's edges so they stay outside any layout. */
export function edgeSpots(layout: Pick<Layout, "width" | "depth">): Array<[number, number]> {
  const stretch = (v: number, size: number, base: number) => (v < 0 ? v : v > base ? size + (v - base) : (v / base) * size);
  return EDGE.map(([x, z]) => [stretch(x, layout.width, DEFAULT.width), stretch(z, layout.depth, DEFAULT.depth)]);
}
