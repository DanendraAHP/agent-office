// File-based storage in ~/.claude-office: token, settings, roster templates, layouts and a state snapshot.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  createDefaultLayout,
  createState,
  parseTemplate,
  resolveRoster,
  serializeTemplate,
  THEMES,
  type AgentTemplate,
  type Layout,
  type OfficeState,
  type ThemeId,
} from "@claude-office/shared";
import { dataDir, paths } from "./paths.ts";

export interface Settings {
  activeLayoutId: string;
  /** When true, approvals go straight to the terminal instead of the office inbox. */
  emAway: boolean;
  /** How long the office holds a permission request before handing it back to the terminal. */
  approvalTimeoutSec: number;
  /** Project folders recently used for new floors, newest first. */
  recentFolders: string[];
  /** Visual theme of the office. */
  theme: ThemeId;
  /** Use the theme's names for rooms, buttons and the inbox title. */
  themedNames: boolean;
  /** Snow, flicker, holograms. Off by default; the browser also turns them off under reduced motion. */
  ambient: boolean;
}

const DEFAULT_SETTINGS: Settings = { activeLayoutId: "default", emAway: false, approvalTimeoutSec: 240, recentFolders: [], theme: "modern", themedNames: true, ambient: false };
export const MAX_APPROVAL_TIMEOUT_SEC = 290; // the hook itself times out at 300 s

const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

/** Write via a temp file so a crash never leaves half a file. */
export function writeFileAtomic(file: string, content: string) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

export function initDataDir() {
  ensureDir(dataDir);
  ensureDir(paths.roster);
  ensureDir(paths.layouts);
}

// ------------------------------------------------------------------ token

export function getOrCreateToken(): string {
  initDataDir();
  try {
    const t = fs.readFileSync(paths.token, "utf8").trim();
    if (/^[0-9a-f]{32,}$/.test(t)) return t;
  } catch {
    /* create below */
  }
  const token = crypto.randomBytes(24).toString("hex");
  fs.writeFileSync(paths.token, token, { mode: 0o600 });
  return token;
}

// ------------------------------------------------------------------ settings

export function loadSettings(): Settings {
  const s = { ...DEFAULT_SETTINGS, ...readJson<Partial<Settings>>(paths.settings, {}) };
  if (!Array.isArray(s.recentFolders)) s.recentFolders = [];
  if (!THEMES.includes(s.theme)) s.theme = DEFAULT_SETTINGS.theme;
  if (typeof s.themedNames !== "boolean") s.themedNames = DEFAULT_SETTINGS.themedNames;
  if (typeof s.ambient !== "boolean") s.ambient = DEFAULT_SETTINGS.ambient;
  s.approvalTimeoutSec = Math.min(MAX_APPROVAL_TIMEOUT_SEC, Math.max(10, Number(s.approvalTimeoutSec) || DEFAULT_SETTINGS.approvalTimeoutSec));
  return s;
}

export function saveSettings(s: Settings) {
  writeFileAtomic(paths.settings, JSON.stringify(s, null, 2));
}

// ------------------------------------------------------------------ roster

function readTemplatesFrom(dir: string, builtIn: boolean): { templates: AgentTemplate[]; errors: Record<string, string[]> } {
  const templates: AgentTemplate[] = [];
  const errors: Record<string, string[]> = {};
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f));
  } catch {
    return { templates, errors };
  }
  for (const file of files.sort()) {
    const id = file.replace(/\.ya?ml$/i, "");
    try {
      const t = parseTemplate(fs.readFileSync(path.join(dir, file), "utf8"), id);
      if (builtIn) t.builtIn = true;
      templates.push(t);
    } catch (e) {
      errors[id] = [`could not read ${file}: ${(e as Error).message}`];
    }
  }
  return { templates, errors };
}

/** Built-in templates from the plugin, overridden by the user's own templates with the same id. */
export function loadRoster() {
  const builtIn = readTemplatesFrom(paths.builtInRoster, true);
  const user = readTemplatesFrom(paths.roster, false);
  const byId = new Map<string, AgentTemplate>();
  for (const t of builtIn.templates) byId.set(t.id, t);
  for (const t of user.templates) byId.set(t.id, t);
  const templates = [...byId.values()];
  const builtInIds = new Set(builtIn.templates.map((t) => t.id));
  const resolution = resolveRoster(templates);
  return {
    templates,
    builtInIds: [...builtInIds],
    resolved: resolution.resolved,
    errors: { ...builtIn.errors, ...user.errors, ...resolution.errors },
  };
}
export type RosterSnapshot = ReturnType<typeof loadRoster>;

export function saveUserTemplate(t: AgentTemplate) {
  if (!SAFE_ID.test(t.id)) throw new Error(`invalid template id "${t.id}"`);
  writeFileAtomic(path.join(paths.roster, `${t.id}.yaml`), serializeTemplate(t));
}

export function deleteUserTemplate(id: string): boolean {
  if (!SAFE_ID.test(id)) return false;
  const file = path.join(paths.roster, `${id}.yaml`);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

// ------------------------------------------------------------------ layouts

export function loadLayouts(): Layout[] {
  initDataDir();
  const layouts: Layout[] = [];
  for (const file of fs.readdirSync(paths.layouts).filter((f) => f.endsWith(".json"))) {
    const l = readJson<Layout | null>(path.join(paths.layouts, file), null);
    if (l && Array.isArray(l.rooms) && Array.isArray(l.furniture)) layouts.push(l);
  }
  if (!layouts.some((l) => l.id === "default")) {
    const def = createDefaultLayout();
    saveLayout(def);
    layouts.unshift(def);
  }
  return layouts;
}

export function validateLayout(l: unknown): string | null {
  const x = l as Layout;
  if (!x || typeof x !== "object") return "layout must be an object";
  if (!SAFE_ID.test(String(x.id))) return "layout id must be lowercase letters, digits and dashes";
  if (typeof x.name !== "string" || !x.name.trim()) return "layout needs a name";
  if (!Array.isArray(x.rooms) || !Array.isArray(x.furniture)) return "layout needs rooms and furniture arrays";
  if (!(x.width > 0 && x.width <= 200 && x.depth > 0 && x.depth <= 200)) return "layout size must be between 1 and 200 metres";
  for (const r of x.rooms) {
    if (typeof r.id !== "string" || !(r.w > 0) || !(r.d > 0)) return `room ${r?.id ?? "?"} is invalid`;
    if (!Array.isArray(r.roles)) return `room ${r.id} needs a roles list`;
  }
  return null;
}

export function saveLayout(l: Layout) {
  const err = validateLayout(l);
  if (err) throw new Error(err);
  writeFileAtomic(path.join(paths.layouts, `${l.id}.json`), JSON.stringify(l, null, 2));
}

export function deleteLayout(id: string): boolean {
  if (!SAFE_ID.test(id) || id === "default") return false;
  const file = path.join(paths.layouts, `${id}.json`);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

// ------------------------------------------------------------------ state snapshot

/** Load the last state; nothing can still be waiting after a restart. */
export function loadState(): OfficeState {
  const s = readJson<OfficeState>(paths.state, createState());
  if (!s.floors || !s.agents) return createState();
  s.inbox = [];
  for (const a of Object.values(s.agents)) {
    if (a.status === "waiting" || a.status === "working" || a.status === "reviewing") {
      a.status = a.agentId === null ? "idle" : "done";
      a.bubble = a.agentId === null ? "quiet" : "done";
    }
  }
  return s;
}

let saveTimer: NodeJS.Timeout | null = null;
export function saveStateSoon(s: OfficeState) {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      writeFileAtomic(paths.state, JSON.stringify({ ...s, inbox: [] }));
    } catch {
      /* best effort */
    }
  }, 2000);
}
