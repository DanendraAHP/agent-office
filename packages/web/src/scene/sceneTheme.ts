// Scene values per theme that can't be CSS variables: canvas fonts for the floor decals, link stroke
// patterns, and themed room names. Ported from the design handoff's office-scene.js (THEMES).
import { createDefaultLayout, type Room, type ThemeId } from "@claude-office/shared";

export interface DecalStyle {
  font: string;
  color: string;
  /** Color of the EM office's name. */
  em: string;
  /** Extra letter spacing in canvas pixels. */
  track: number;
  upper: boolean;
}

export interface LinkStyle {
  color: string;
  dash: string;
  width: number;
  cap?: "round" | "butt";
}

export interface SceneTheme {
  decal: DecalStyle;
  deleg: LinkStyle;
  wait: LinkStyle;
  /** Themed room names by default-layout room id. */
  rooms?: Record<string, string>;
}

export const SCENE_THEMES: Record<ThemeId, SceneTheme> = {
  modern: {
    decal: { font: '600 64px "Geist Mono", ui-monospace, monospace', color: "rgba(190,205,222,0.78)", em: "rgba(253,186,116,0.85)", track: 8, upper: true },
    deleg: { color: "#60a5fa", dash: "7 5", width: 2 },
    wait: { color: "#fb923c", dash: "7 5", width: 2 },
  },
  vikings: {
    decal: { font: '600 66px "Cinzel", Georgia, serif', color: "rgba(240,224,194,0.8)", em: "rgba(255,170,100,0.9)", track: 6, upper: true },
    deleg: { color: "#d8b98a", dash: "1.5 6", width: 2.5, cap: "round" },
    wait: { color: "#ff8a3d", dash: "9 5", width: 2.2 },
    rooms: {
      ops: "Longship Dock",
      "be-room": "The Forge",
      "em-office": "Jarl's High Seat",
      "tech-lead": "Chieftain's Table",
      "spec-desk": "Saga Scribe",
      "fe-room": "Rune Carvers",
      "data-room": "Mímir's Well",
      "review-room": "The Thing",
      security: "Shield Wall",
      "qa-lab": "Proving Grounds",
      library: "Rune Stones",
      "hot-desks": "Mercenary Camp",
      pantry: "Mead Hall",
    },
  },
  fantasy: {
    decal: { font: '400 70px "IM Fell English SC", Georgia, serif', color: "rgba(240,230,205,0.85)", em: "rgba(255,205,120,0.95)", track: 3, upper: false },
    deleg: { color: "#b49cff", dash: "1.5 6", width: 3, cap: "round" },
    wait: { color: "#ff9a3c", dash: "8 5", width: 2.2 },
    rooms: {
      ops: "Gatehouse",
      "be-room": "Smithy",
      "em-office": "Throne Room",
      "tech-lead": "War Room",
      "spec-desk": "Scriptorium",
      "fe-room": "Illuminators",
      "data-room": "Alchemist's Vault",
      "review-room": "Council Chamber",
      security: "Watchtower",
      "qa-lab": "Testing Dungeon",
      library: "Mage Tower Library",
      "hot-desks": "Adventurers' Guild",
      pantry: "Tavern",
    },
  },
  renaissance: {
    decal: { font: 'italic 600 74px "Cormorant Garamond", Georgia, serif', color: "rgba(66,42,22,0.8)", em: "rgba(140,40,20,0.9)", track: 2, upper: false },
    deleg: { color: "#6b4a2b", dash: "10 3 2 3", width: 1.8 },
    wait: { color: "#c2410c", dash: "8 4", width: 2.2 },
    rooms: {
      ops: "Waterworks",
      "be-room": "Engineers' Workshop",
      "em-office": "Patron's Study",
      "tech-lead": "Maestro's Studio",
      "spec-desk": "Codex Desk",
      "fe-room": "Painters' Atelier",
      "data-room": "Counting House",
      "review-room": "The Accademia",
      security: "Locksmiths' Guild",
      "qa-lab": "Hall of Experiments",
      library: "Biblioteca",
      "hot-desks": "Apprentices' Bench",
      pantry: "Courtyard Loggia",
    },
  },
  futuristic: {
    decal: { font: '700 60px "Space Mono", monospace', color: "rgba(110,225,255,0.88)", em: "rgba(255,120,220,0.95)", track: 9, upper: true },
    deleg: { color: "#22d3ee", dash: "16 4", width: 2.2 },
    wait: { color: "#ff8a2a", dash: "6 4", width: 2.2 },
    rooms: {
      ops: "Reactor & Docking",
      "be-room": "Core Systems Bay",
      "em-office": "Command Bridge",
      "tech-lead": "Ops Deck",
      "spec-desk": "Mission Planning",
      "fe-room": "Holo Studio",
      "data-room": "Quantum Vault",
      "review-room": "Review Pod",
      security: "Defense Grid",
      "qa-lab": "Simulation",
      library: "Archive Core",
      "hot-desks": "Drone Bay",
      pantry: "Hydroponics Lounge",
    },
  },
};

/** One full dash cycle near 48 px, so the moving dashes loop without a jump. */
export function dashCycle(dash: string): number {
  const period = dash.split(/[\s,]+/).map(Number).filter((n) => n > 0).reduce((a, b) => a + b, 0) || 12;
  return period * Math.max(1, Math.round(48 / period));
}

const DEFAULT_ROOM_NAMES = new Map(createDefaultLayout().rooms.map((r) => [r.id, r.name]));

/**
 * The name painted on a room's floor. With themed names on, a default room the EM hasn't renamed takes the
 * theme's name. The " · Worktrees" and " · You" hints are dropped; the floor shows just the room.
 */
export function roomDisplayName(room: Pick<Room, "id" | "name">, theme: ThemeId, themedNames: boolean): string {
  const themed = themedNames ? SCENE_THEMES[theme].rooms?.[room.id] : undefined;
  const name = themed && DEFAULT_ROOM_NAMES.get(room.id) === room.name ? themed : room.name;
  return name.replace(/\s+·\s+(Worktrees|You)$/i, "");
}
