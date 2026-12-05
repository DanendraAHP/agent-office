// "New floor" (design 4a): a popover from the + New floor tab. Pick a project folder and an agent;
// the office opens a terminal running Claude Code there. The office stays visible behind a light dim.
import { COLOR_HEX } from "@claude-office/shared";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import { modelChoice, MODEL_CHOICES } from "../capabilities.ts";
import { branchFor, floorSlug, placeUnder, type Placement } from "../newFloor.ts";
import { useStore } from "../store.ts";
import { baseName } from "../view.ts";
import { Dropdown, type DropdownOption } from "./Dropdown.tsx";

interface LauncherInfo {
  terminal: string;
  available: boolean;
  pluginInstalled: boolean;
  platform: string;
}

const WIDTH = 580;
const MODES: Array<[string, string]> = [
  ["", "Ask before edits and commands (default)"],
  ["acceptEdits", "Accept file edits automatically"],
  ["plan", "Plan only, no changes"],
  ["auto", "Auto mode"],
];
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function NewFloorDialog() {
  const roster = useStore((s) => s.roster);
  const settings = useStore((s) => s.settings);
  const office = useStore((s) => s.office);
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  // Set by "Edit and retry" on a floor that failed to start, or by the builder's "try it on a floor".
  const prefill = useStore((s) => s.newFloorPrefill);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  const [dimTop, setDimTop] = useState(0);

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

  const agents = useMemo<DropdownOption[]>(() => {
    const list = Object.values(roster?.resolved ?? {}).filter((r) => !r.abstract);
    const builtIn = new Set(roster?.builtInIds ?? []);
    const custom = new Set((roster?.templates ?? []).filter((t) => !t.builtIn).map((t) => t.id));
    return [
      ...list
        .sort((a, b) => Number(b.kind === "lead") - Number(a.kind === "lead") || a.displayName.localeCompare(b.displayName))
        .map((r) => ({
          value: r.id,
          label: r.displayName,
          dot: r.avatar.shirt ?? (r.color ? COLOR_HEX[r.color] : undefined),
          tag: r.model ? { text: r.model, color: modelChoice(r.model)?.tag } : undefined,
          note: custom.has(r.id) && !builtIn.has(r.id) ? "sync first" : undefined,
        })),
      { value: "", label: "Plain Claude (no agent)" },
    ];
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

  // Under the + New floor tab; follows it when the window changes size.
  useLayoutEffect(() => {
    const measure = () => {
      const tab = document.querySelector(".floor-tab.new");
      const bar = document.querySelector(".topbar");
      const r = tab?.getBoundingClientRect();
      setDimTop(bar?.getBoundingClientRect().bottom ?? 0);
      setPlace(r ? placeUnder(r, window.innerWidth, Math.min(WIDTH, window.innerWidth - 24)) : null);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const close = () => {
    set({ newFloorOpen: false, newFloorPrefill: null });
    (document.querySelector(".floor-tab.new") as HTMLElement | null)?.focus();
  };
  // A click anywhere outside closes it (the tab itself toggles it).
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!box.current?.contains(t) && !t.closest?.(".floor-tab.new")) set({ newFloorOpen: false, newFloorPrefill: null });
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [set]);

  const floorName = name.trim() || baseName(cwd.trim()) || "";
  const agentModel = agent ? roster?.resolved[agent]?.model : undefined;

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

  const blocked = busy !== "" || !cwd.trim() || (info !== null && !info.available);
  const launch = async () => {
    if (!cwd.trim()) return notify("Pick a project folder first.", "error");
    if (blocked) return;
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
          worktree: worktree ? floorSlug(floorName) || true : undefined,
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

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void launch();
    } else if (e.key === "Tab" && box.current) {
      // Keep Tab inside the popover.
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last?.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first?.focus());
    }
  };

  const width = Math.min(WIDTH, window.innerWidth - 24);
  return (
    <>
      <div className="popover-dim" style={{ top: dimTop }} aria-hidden />
      <div
        ref={box}
        className="popover new-floor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-floor-title"
        style={place ? { left: place.left, top: place.top, width } : { left: "50%", top: 80, width, transform: "translateX(-50%)" }}
        onKeyDown={onKeyDown}
      >
        {place && <span className="popover-arrow" style={{ left: place.arrow }} aria-hidden />}
        <div className="nf-head">
          <h3 id="new-floor-title">New floor</h3>
          <span className="muted small">
            Opens {info ? <strong className="nf-term">{info.terminal}</strong> : "a terminal"} with Claude Code running in your project.
          </span>
          <button className="close push" aria-label="Close" onClick={close}>
            ×
          </button>
        </div>

        <label className="nf-field">
          Project folder
          <div className="folder-row">
            <input autoFocus className="mono" list="office-folders" value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder={info?.platform === "win32" ? "C:\\path\\to\\project" : "/path/to/project"} />
            <button type="button" className="btn" onClick={browse} disabled={busy !== ""}>
              {busy === "browse" ? "Choose in the window…" : "Browse…"}
            </button>
          </div>
          <datalist id="office-folders">
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </label>
        {folders.length > 0 && (
          <div className="recent" role="group" aria-label="Recent folders">
            {folders.slice(0, 5).map((f) => (
              <button key={f} type="button" className={`chip${f === cwd ? " on" : ""}`} aria-pressed={f === cwd} onClick={() => setCwd(f)} title={f}>
                {baseName(f)}
              </button>
            ))}
          </div>
        )}

        <div className="row2">
          <label className="nf-field">
            Floor name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={floorName || "REV-123 date filter"} />
          </label>
          <div className="nf-field">
            <span>Lead agent</span>
            <Dropdown label="Lead agent" value={agent} options={agents} onChange={setAgent} />
          </div>
        </div>

        <label className="nf-field">
          <span>
            First task
            <span className="nf-sub muted small">optional; leave empty to type it in the terminal</span>
          </span>
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Add a date-range filter to the budget list endpoint" />
        </label>

        <div className={`nf-more${advanced ? " open" : ""}`}>
          <button type="button" className="link-btn left" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
            <span className="caret" aria-hidden>
              {advanced ? "▾" : "▸"}
            </span>{" "}
            {advanced ? "Fewer" : "More"} options
          </button>
          {advanced && (
            <div className="nf-grid">
              <span className="nf-key" id="nf-model">
                Model
              </span>
              <div className="seg-control" role="radiogroup" aria-labelledby="nf-model">
                {[{ id: "", name: agent ? `agent's (${agentModel ?? "default"})` : "your default" }, ...MODEL_CHOICES.map((m) => ({ id: m.id, name: m.id }))].map((m) => (
                  <button key={m.id || "default"} type="button" role="radio" aria-checked={model === m.id} className={`mono${model === m.id ? " on" : ""}`} onClick={() => setModel(m.id)}>
                    {m.name}
                  </button>
                ))}
              </div>
              <label className="nf-key" htmlFor="nf-mode">
                Permissions
              </label>
              <select id="nf-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                {MODES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <label className="toggle nf-worktree">
                <input type="checkbox" role="switch" checked={worktree} onChange={(e) => setWorktree(e.target.checked)} />
                <span className="track" aria-hidden />
                Work in its own git worktree
                <span className="muted mono small">branch {branchFor(floorName)}</span>
              </label>
            </div>
          )}
        </div>

        {info && !info.available && (
          <div className="errors" role="alert">
            No terminal program was found on this computer.
          </div>
        )}
        <div className="nf-actions">
          <button className="btn primary" onClick={launch} disabled={blocked}>
            {busy === "launch" ? "Opening…" : "Open floor"}
          </button>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <span className="muted mono small push">Ctrl+Enter · Esc</span>
        </div>
      </div>
    </>
  );
}
