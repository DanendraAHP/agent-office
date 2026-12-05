import { THEMES, type ThemeId } from "@claude-office/shared";
import { useEffect, useRef, useState } from "react";
import { THEME_NAME, THEME_TITLE } from "../copy.ts";
import { cameraCommand } from "../scene/Office.tsx";
import { closeDirectory, toggleEditing, useCopy, useStore } from "../store.ts";
import { floorTab } from "../strip.ts";
import { Glyph } from "./Glyph.tsx";
import { putSettings } from "./Settings.tsx";

export function TopBar() {
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const now = useStore((s) => s.now);
  const editing = useStore((s) => s.editing);
  const panel = useStore((s) => s.panel);
  const offline = useStore((s) => s.connection === "closed");
  const lastSeen = useStore((s) => s.lastSeen);
  const emAway = useStore((s) => s.settings?.emAway ?? false);
  const newFloorOpen = useStore((s) => s.newFloorOpen);
  const set = useStore((s) => s.set);
  const t = useCopy();
  const nav = useRef<HTMLElement>(null);

  const floors = office ? Object.values(office.floors).sort((a, b) => (a.endedAt ? 1 : 0) - (b.endedAt ? 1 : 0) || b.updatedAt - a.updatedAt) : [];
  const noFloors = !!office && floors.length === 0;

  // Keep the selected tab in view; the row clips instead of wrapping.
  useEffect(() => {
    nav.current?.querySelector(".floor-tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [floorId]);

  return (
    <header className="topbar">
      <div className="wordmark">Claude Workspace</div>
      <nav
        className={`floors${offline ? " stale" : ""}`}
        ref={nav}
        aria-label="Floors"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        <button
          className={`floor-tab new${noFloors ? " highlight" : ""}${newFloorOpen ? " open" : ""}`}
          onClick={() => set({ newFloorOpen: !newFloorOpen, newFloorPrefill: null })}
          disabled={editing}
          aria-haspopup="dialog"
          aria-expanded={newFloorOpen}
          title="Open Claude Code in a terminal for a project"
        >
          <span className="plus">+</span>
          {t("newFloor")}
        </button>
        {floors.map((f) => {
          const tab = floorTab(office!, f, now, t("waitingTab"), offline ? lastSeen : null);
          const count = office!.inbox.filter((i) => i.sessionId === f.sessionId).length;
          return (
            <button
              key={f.sessionId}
              className={`floor-tab tone-${tab.tone}${f.sessionId === floorId ? " active" : ""}`}
              onClick={() => set({ floorId: f.sessionId, selectedAgent: null })}
              // While editing the office the tabs rest (dimmed); the layout is the same on every floor.
              disabled={editing}
              title={f.cwd}
              aria-current={f.sessionId === floorId ? "page" : undefined}
            >
              <Glyph kind={tab.glyph} />
              <span className="floor-name">{f.name}</span>
              {count > 0 ? <span className="count">{count}</span> : <span />}
              <span className="floor-sub">{tab.sub}</span>
            </button>
          );
        })}
      </nav>
      <div className="actions">
        {!editing && (
          <div className="seg" role="group" aria-label="Camera">
            <button title="Rotate left" aria-label="Rotate left" onClick={() => cameraCommand("left")}>⟲</button>
            <button title="Rotate right" aria-label="Rotate right" onClick={() => cameraCommand("right")}>⟳</button>
            <button title="Fit the office on screen" aria-label="Fit the office on screen" onClick={() => cameraCommand("fit")}>⤢</button>
          </div>
        )}
        <button className={`btn${panel === "directory" ? " on" : ""}`} onClick={() => (panel === "directory" ? closeDirectory() : set({ panel: "directory" }))}>
          Directory
        </button>
        <button className={`btn${editing ? " exit-editor" : ""}`} onClick={toggleEditing}>
          {editing ? "Exit editor" : t("editOffice")}
        </button>
        {!editing && <ThemeMenu />}
        <button className={`btn${panel === "settings" ? " on" : ""}${emAway ? " away" : ""}`} onClick={() => (panel === "settings" ? set({ panel: "none" }) : closeDirectory() && set({ panel: "settings" }))}>
          {emAway ? "EM away" : "Settings"}
        </button>
      </div>
    </header>
  );
}

function ThemeMenu() {
  const settings = useStore((s) => s.settings);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const theme = settings?.theme ?? "modern";

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const choose = (id: ThemeId) => {
    setOpen(false);
    if (id !== theme) putSettings({ theme: id });
  };

  return (
    <div className="menu-wrap" ref={box}>
      <button className="btn theme-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} disabled={!settings}>
        <span className="muted">Theme</span>
        {THEME_NAME[theme]}
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="menu" role="menu">
          {THEMES.map((id) => (
            <button key={id} role="menuitemradio" aria-checked={id === theme} className={id === theme ? "on" : ""} onClick={() => choose(id)}>
              {THEME_TITLE[id]}
              {id === theme && <span className="check">✓</span>}
            </button>
          ))}
          <p className="menu-note">Previews, themed names and ambient effects are in Settings.</p>
        </div>
      )}
    </div>
  );
}
