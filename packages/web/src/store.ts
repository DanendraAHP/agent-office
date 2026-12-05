import { create } from "zustand";
import type { AgentTemplate, FurnitureType, Layout, OfficeState, ResolvedAgent, ScriptTool, SkillInfo } from "@claude-office/shared";
import { api, type ServerMessage, type Settings } from "./api.ts";
import { copyFor, type CopyKey } from "./copy.ts";
import { dropNoop, sameLayout } from "./editorView.ts";
import { initialRail, railCollapse, railDismissPeek, railOpenPeek, railPin, type RailState } from "./rail.ts";

export interface RosterData {
  templates: AgentTemplate[];
  builtInIds: string[];
  resolved: Record<string, ResolvedAgent>;
  errors: Record<string, string[]>;
}

export type EditTool = { kind: "select" } | { kind: "draw-room" } | { kind: "place"; type: FurnitureType };
export type Selection = { kind: "room"; id: string } | { kind: "furniture"; id: string } | null;
export type Panel = "none" | "directory" | "settings";
export type DirectorySection = "roster" | "skills" | "tools" | "mcp";
export type PermissionLevel = "allowed" | "asks" | "blocked";

export type McpToolLevel = "allowed" | "asks" | "hidden";

export interface McpServerInfo {
  name: string;
  scope: "user" | "project" | "local" | "plugin";
  plugin?: string;
  transport: "stdio" | "http" | "sse";
  target: string;
  env: Array<{ key: string; value: string; secret: boolean }>;
  headers: Array<{ key: string; value: string; secret: boolean }>;
  levels: Record<string, McpToolLevel>;
}

export interface McpTestResult {
  status: "connected" | "needs-auth" | "error" | "unsupported";
  ms: number;
  tools?: Array<{ name: string; description?: string; readOnly?: boolean }>;
  error?: string;
}

export const mcpKey = (s: { scope: string; name: string }) => `${s.scope}:${s.name}`;

/** Skills and tools for the Directory, read for the current floor's project. */
export interface Catalog {
  project: string | null;
  skills: SkillInfo[];
  builtIn: Array<{ name: string; level: PermissionLevel }>;
  scripts: ScriptTool[];
  /** Claude Code settings files the levels came from. */
  sources: string[];
}

/** Values to fill the New floor form with (from "Edit and retry"). `replaces` is the failed floor to remove after a good launch. */
export interface NewFloorPrefill {
  cwd: string;
  name?: string;
  agent?: string | null;
  prompt?: string;
  replaces?: string;
}

interface Store {
  connection: "connecting" | "open" | "closed" | "unauthorized";
  /** Failed reconnects in a row. */
  connAttempt: number;
  /** When the server last sent anything (for "as of 14:52"). */
  lastSeen: number | null;
  /** The EM's home folder, to show project paths as ~/… */
  home: string;
  /** Reconnect now instead of waiting for the backoff. */
  retry: () => void;
  office: OfficeState | null;
  roster: RosterData | null;
  layouts: Layout[];
  activeLayoutId: string;
  settings: Settings | null;
  now: number;

  floorId: string | null;
  panel: Panel;
  directorySection: DirectorySection;
  /** The agent open in the Directory's roster editor. */
  rosterSelected: string | null;
  /** The roster editor has unsaved changes (asked before leaving). */
  rosterDirty: boolean;
  /** Whose room the Directory's live office shows. */
  rosterFocus: string | null;
  /** The Directory section whose AI builder is open (it takes the office view's place). */
  builderOpen: DirectorySection | null;
  catalog: Catalog | null;
  /** MCP servers Claude Code has configured for this project, and the last test of each (by scope:name). */
  mcp: { servers: McpServerInfo[]; project: string | null } | null;
  mcpStatus: Record<string, McpTestResult & { at: number }>;
  /** The agent editor sent the EM here to add a new tool or skill; "Add and attach" goes back. */
  directoryReturn: { agentName: string; kind: "tools" | "skills" } | null;
  /** Something to add to the open agent's draft when the editor shows again. */
  pendingAttach: { kind: "tools" | "skills"; value: string } | null;
  rail: RailState;
  newFloorOpen: boolean;
  newFloorPrefill: NewFloorPrefill | null;
  /** Floors whose "type your first task in the terminal" hint was hidden. */
  hiddenHints: string[];
  /** Inbox items being handed back to the terminal, with the time the Undo window closes. */
  handBacks: Record<string, number>;
  selectedAgent: string | null;
  toast: { text: string; kind: "info" | "error" } | null;

  // Room editor
  editing: boolean;
  draft: Layout | null;
  past: Layout[];
  future: Layout[];
  dirty: boolean;
  /** The layout as last opened or saved; the draft is dirty when it differs. */
  saved: Layout | null;
  /** Undo depth at the last save, to count unsaved changes. */
  savedDepth: number;
  tool: EditTool;
  selection: Selection;
  view: "iso" | "top";

  receive: (m: ServerMessage) => void;
  set: (p: Partial<Store>) => void;
  notify: (text: string, kind?: "info" | "error") => void;
  setRail: (fn: (r: RailState) => RailState) => void;
  openInbox: () => void;
  collapseInbox: () => void;
  openPeek: () => void;
  dismissPeek: () => void;
  startEditing: () => void;
  stopEditing: () => void;
  /** Change the draft layout; `record` pushes the previous draft onto the undo stack. */
  editDraft: (fn: (l: Layout) => Layout, record?: boolean) => void;
  /** Push the current draft onto the undo stack (call once before a drag). */
  checkpoint: () => void;
  /** After a drag: a click that moved nothing takes its undo entry back. */
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
}

const clone = <T,>(x: T): T => structuredClone(x);

export const useStore = create<Store>((set, get) => ({
  connection: "connecting",
  connAttempt: 0,
  lastSeen: null,
  home: "",
  retry: () => {},
  office: null,
  roster: null,
  layouts: [],
  activeLayoutId: "default",
  settings: null,
  now: Date.now(),
  floorId: null,
  panel: "none",
  directorySection: "roster",
  rosterSelected: null,
  rosterDirty: false,
  rosterFocus: null,
  builderOpen: null,
  catalog: null,
  mcp: null,
  mcpStatus: {},
  directoryReturn: null,
  pendingAttach: null,
  rail: initialRail,
  newFloorOpen: false,
  newFloorPrefill: null,
  hiddenHints: [],
  handBacks: {},
  selectedAgent: null,
  toast: null,
  editing: false,
  draft: null,
  past: [],
  future: [],
  dirty: false,
  saved: null,
  savedDepth: 0,
  tool: { kind: "select" },
  selection: null,
  view: "iso",

  receive: (m) => {
    set({ lastSeen: Date.now() });
    switch (m.type) {
      case "hello":
        set({ home: m.home ?? "" });
        break;
      case "state": {
        const s = get();
        let floorId = s.floorId;
        if (!floorId || !m.state.floors[floorId]) {
          const floors = Object.values(m.state.floors).sort((a, b) => b.updatedAt - a.updatedAt);
          floorId = floors[0]?.sessionId ?? null;
        }
        set({ office: m.state, floorId });
        break;
      }
      case "roster":
        set({ roster: { templates: m.templates, builtInIds: m.builtInIds, resolved: m.resolved, errors: m.errors } });
        break;
      case "layouts":
        set({ layouts: m.layouts, activeLayoutId: m.activeLayoutId });
        break;
      case "settings":
        set({ settings: m.settings });
        break;
      case "tick":
        set({ now: m.now });
        break;
    }
  },
  set: (p) => set(p),
  setRail: (fn) => {
    const next = fn(get().rail);
    if (next !== get().rail) set({ rail: next });
  },
  // The inbox and the Settings sheet share the right column: opening the inbox closes Settings.
  openInbox: () => set({ rail: railPin(get().rail), ...(get().panel === "settings" ? { panel: "none" as Panel } : {}) }),
  collapseInbox: () => set({ rail: railCollapse(get().rail) }),
  openPeek: () => set({ rail: railOpenPeek(get().rail), ...(get().panel === "settings" ? { panel: "none" as Panel } : {}) }),
  dismissPeek: () => set({ rail: railDismissPeek(get().rail) }),
  notify: (text, kind = "info") => {
    set({ toast: { text, kind } });
    const current = get().toast;
    setTimeout(() => get().toast === current && set({ toast: null }), kind === "error" ? 6000 : 3500);
  },
  startEditing: () => {
    const s = get();
    const layout = s.layouts.find((l) => l.id === s.activeLayoutId) ?? s.layouts[0];
    if (!layout) return;
    set({ editing: true, draft: clone(layout), saved: clone(layout), past: [], future: [], dirty: false, savedDepth: 0, tool: { kind: "select" }, selection: null, view: "top", selectedAgent: null });
  },
  stopEditing: () => set({ editing: false, draft: null, saved: null, past: [], future: [], dirty: false, selection: null, tool: { kind: "select" }, view: "iso" }),
  editDraft: (fn, record = true) => {
    const { draft, past } = get();
    if (!draft) return;
    const next = fn(clone(draft));
    if (sameLayout(next, draft)) return;
    set({ draft: next, dirty: !sameLayout(next, get().saved), ...(record ? { past: [...past.slice(-80), draft], future: [] } : {}) });
  },
  checkpoint: () => {
    const { draft, past } = get();
    if (draft) set({ past: [...past.slice(-80), clone(draft)], future: [] });
  },
  endGesture: () => {
    const { draft, past } = get();
    if (!draft) return;
    const kept = dropNoop(past, draft);
    if (kept !== past) set({ past: kept });
  },
  undo: () => {
    const { past, draft, future } = get();
    if (!past.length || !draft) return;
    const prev = past[past.length - 1];
    set({ draft: prev, past: past.slice(0, -1), future: [draft, ...future], dirty: !sameLayout(prev, get().saved) });
  },
  redo: () => {
    const { past, draft, future } = get();
    if (!future.length || !draft) return;
    set({ draft: future[0], future: future.slice(1), past: [...past, draft], dirty: !sameLayout(future[0], get().saved) });
  },
}));

/** The layout to draw: the draft while editing, otherwise the active layout. */
export function useLayout(): Layout | null {
  return useStore((s) => s.draft ?? s.layouts.find((l) => l.id === s.activeLayoutId) ?? s.layouts[0] ?? null);
}

/** Wording for the current theme (or the plain wording when themed names are off). */
export function useCopy(): (key: CopyKey) => string {
  const theme = useStore((s) => s.settings?.theme ?? "modern");
  const themed = useStore((s) => s.settings?.themedNames ?? true);
  return (key) => copyFor(key, theme, themed);
}

/** Enter the office editor, or leave it (asking first when there are unsaved changes). */
export function toggleEditing() {
  const s = useStore.getState();
  if (!s.editing) {
    if (!closeDirectory()) return;
    return s.startEditing();
  }
  if (s.dirty && !confirm("Discard unsaved office changes?")) return;
  s.stopEditing();
}

/** Leave the Directory, asking first when an agent has unsaved changes. Returns false if the EM stayed. */
export function closeDirectory(): boolean {
  const s = useStore.getState();
  if (s.panel !== "directory") return true;
  if (s.rosterDirty && !confirm("Discard unsaved changes to this agent?")) return false;
  s.set({ panel: "none", rosterDirty: false });
  return true;
}

/** Open the Directory on an agent (from the agent card). */
export function openInRoster(id: string) {
  useStore.getState().set({ panel: "directory", directorySection: "roster", rosterSelected: id });
}

/** The project folder of the selected floor, where project skills and settings live. */
export function currentProject(): string | null {
  const s = useStore.getState();
  const floor = s.floorId ? s.office?.floors[s.floorId] : undefined;
  return floor?.cwd ?? null;
}

/** Load (or reload) the Directory's skills and tools. */
export async function loadCatalog(): Promise<void> {
  const project = currentProject();
  const q = project ? `?project=${encodeURIComponent(project)}` : "";
  try {
    const [skills, tools] = await Promise.all([
      api<{ skills: SkillInfo[] }>(`skills${q}`),
      api<{ builtIn: Catalog["builtIn"]; scripts: ScriptTool[]; sources: string[]; project: string | null }>(`tools${q}`),
    ]);
    // The server says whether the floor's folder exists; project skills and test runs need it.
    useStore.getState().set({ catalog: { project: tools.project, skills: skills.skills, builtIn: tools.builtIn, scripts: tools.scripts, sources: tools.sources } });
  } catch (e) {
    useStore.getState().notify(`Couldn't read skills and tools: ${(e as Error).message}`, "error");
  }
}

export async function loadMcp(): Promise<void> {
  try {
    const r = await api<{ servers: McpServerInfo[]; project: string | null }>(`mcp${projectQuery()}`);
    useStore.getState().set({ mcp: r });
  } catch (e) {
    useStore.getState().notify(`Couldn't read MCP servers: ${(e as Error).message}`, "error");
  }
}

/** Test a configured server and remember the result. */
export async function testMcp(s: { scope: string; name: string }): Promise<McpTestResult> {
  const r = await api<McpTestResult>(`mcp/test${projectQuery()}`, { body: { scope: s.scope, name: s.name } }).catch((e: Error) => ({ status: "error" as const, ms: 0, error: e.message }));
  const st = useStore.getState();
  st.set({ mcpStatus: { ...st.mcpStatus, [mcpKey(s)]: { ...r, at: Date.now() } } });
  return r;
}

/** The project query string for catalog calls. */
export const projectQuery = () => {
  const p = currentProject();
  return p ? `?project=${encodeURIComponent(p)}` : "";
};
