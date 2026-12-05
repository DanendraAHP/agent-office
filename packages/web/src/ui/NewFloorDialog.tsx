// "New floor": pick a project folder and an agent; the office opens a terminal running Claude Code there.
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.ts";
import { useStore } from "../store.ts";
import { baseName } from "../view.ts";

interface LauncherInfo {
  terminal: string;
  available: boolean;
  pluginInstalled: boolean;
  platform: string;
}

const MODELS = ["", "sonnet", "opus", "haiku", "fable"];
const MODES: Array<[string, string]> = [
  ["", "Ask before edits and commands (default)"],
  ["acceptEdits", "Accept file edits automatically"],
  ["plan", "Plan only, no changes"],
  ["auto", "Auto mode"],
];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export function NewFloorDialog() {
  const roster = useStore((s) => s.roster);
  const settings = useStore((s) => s.settings);
  const office = useStore((s) => s.office);
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  // Set by "Edit and retry" on a floor that failed to start.
  const prefill = useStore((s) => s.newFloorPrefill);

  const folders = useMemo(() => {
    const fromFloors = Object.values(office?.floors ?? {})
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((f) => f.cwd)
      .filter((c) => c && !c.startsWith("C:/work/"));
    // "c:\x" and "C:/x/" are the same folder.
    const key = (p: string) => p.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
    const seen = new Set<string>();
    return [...(settings?.recentFolders ?? []), ...fromFloors]
      .filter((p) => {
        if (seen.has(key(p))) return false;
        seen.add(key(p));
        return true;
      })
      .slice(0, 12);
  }, [office, settings]);

  const agents = useMemo(() => {
    const list = Object.values(roster?.resolved ?? {}).filter((r) => !r.abstract);
    const builtIn = new Set(roster?.builtInIds ?? []);
    const custom = new Set((roster?.templates ?? []).filter((t) => !t.builtIn).map((t) => t.id));
    return list
      .sort((a, b) => Number(b.kind === "lead") - Number(a.kind === "lead") || a.displayName.localeCompare(b.displayName))
      .map((r) => ({ id: r.id, label: `${r.displayName}${custom.has(r.id) && !builtIn.has(r.id) ? " (custom, sync first)" : ""}` }));
  }, [roster]);

  const [info, setInfo] = useState<LauncherInfo | null>(null);
  const [cwd, setCwd] = useState(prefill?.cwd || folders[0] || "");
  const [name, setName] = useState(prefill?.name ?? "");
  const [agent, setAgent] = useState(prefill && prefill.agent !== undefined ? (prefill.agent ?? "") : "tech-lead");
  const [prompt, setPrompt] = useState(prefill?.prompt ?? "");
  const [advanced, setAdvanced] = useState(false);
  const [model, setModel] = useState("");
  const [mode, setMode] = useState("");
  const [worktree, setWorktree] = useState(false);
  const [busy, setBusy] = useState<"" | "browse" | "launch">("");

  useEffect(() => {
    api<LauncherInfo>("launcher").then(setInfo).catch(() => setInfo(null));
  }, []);

  const close = () => set({ newFloorOpen: false, newFloorPrefill: null });
  const floorName = name.trim() || baseName(cwd.trim()) || "";

  const browse = async () => {
    setBusy("browse");
    try {
      const r = await api<{ path: string | null }>("pick-folder", { body: {} });
      if (r.path) setCwd(r.path);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy("");
    }
  };

  const launch = async () => {
    if (!cwd.trim()) return notify("Pick a project folder first.", "error");
    setBusy("launch");
    try {
      const r = await api<{ sessionId: string; terminal: string }>("floors/launch", {
        body: {
          cwd: cwd.trim(),
          name: name.trim() || undefined,
          agent: agent === "" ? null : agent,
          prompt: prompt.trim() || undefined,
          model: model || undefined,
          permissionMode: mode || undefined,
          worktree: worktree ? slug(floorName) || true : undefined,
        },
      });
      // The retried floor replaces the one that failed to start.
      if (prefill?.replaces) api(`floors/${prefill.replaces}`, { method: "DELETE" }).catch(() => {});
      set({ floorId: r.sessionId, newFloorOpen: false, newFloorPrefill: null, selectedAgent: null });
      notify(`Opened "${floorName}" in ${r.terminal}.`);
    } catch (e) {
      notify((e as Error).message, "error");
      setBusy("");
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className="modal"
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void launch();
        }}
      >
        <div className="modal-head">
          <h3>New floor</h3>
          <button className="close" onClick={close}>×</button>
        </div>
        <p className="muted small">
          Opens {info ? <strong>{info.terminal}</strong> : "a terminal"} with Claude Code running in your project. Type to the floor's lead there; everything shows up here.
        </p>

        <label>
          Project folder
          <div className="folder-row">
            <input autoFocus list="office-folders" value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder={info?.platform === "win32" ? "C:\\path\\to\\project" : "/path/to/project"} />
            <button className="btn" onClick={browse} disabled={busy !== ""}>{busy === "browse" ? "Choose in the window…" : "Browse…"}</button>
          </div>
          <datalist id="office-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
        </label>
        {folders.length > 0 && (
          <div className="recent">
            {folders.slice(0, 5).map((f) => (
              <button key={f} className={`chip${f === cwd ? " on" : ""}`} onClick={() => setCwd(f)} title={f}>{baseName(f)}</button>
            ))}
          </div>
        )}

        <div className="row2">
          <label>
            Floor name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={floorName || "REV-123 date filter"} />
          </label>
          <label>
            Lead agent
            <select value={agent} onChange={(e) => setAgent(e.target.value)}>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              <option value="">Plain Claude (no agent)</option>
            </select>
          </label>
        </div>

        <label>
          First task <span className="muted small">optional; leave empty to type it in the terminal</span>
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Add a date-range filter to the budget list endpoint" />
        </label>

        <button className="link-btn left" onClick={() => setAdvanced(!advanced)}>{advanced ? "Hide" : "More"} options</button>
        {advanced && (
          <div className="advanced">
            <div className="row2">
              <label>Model<select value={model} onChange={(e) => setModel(e.target.value)}>{MODELS.map((m) => <option key={m} value={m}>{m || "(your default)"}</option>)}</select></label>
              <label>Permissions<select value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            </div>
            <label className="check-row">
              <input type="checkbox" checked={worktree} onChange={(e) => setWorktree(e.target.checked)} />
              Work in its own git worktree <span className="muted small">(branch worktree-{slug(floorName) || "…"}; lets several floors change the same repo)</span>
            </label>
          </div>
        )}

        {info && !info.available && <div className="errors">No terminal program was found on this computer.</div>}
        <div className="te-actions">
          <button className="btn primary" onClick={launch} disabled={busy !== "" || !cwd.trim() || (info !== null && !info.available)}>
            {busy === "launch" ? "Opening…" : "Open floor"}
          </button>
          <button className="btn" onClick={close}>Cancel</button>
          <span className="muted small push">Ctrl+Enter</span>
        </div>
      </div>
    </div>
  );
}
