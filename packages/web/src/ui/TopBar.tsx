import { cameraCommand } from "../scene/Office.tsx";
import { useStore } from "../store.ts";
import { clockLabel, floorActivity, timeAgo } from "../view.ts";

const ACTIVITY_COLOR = { waiting: "#fb923c", working: "#4ade80", idle: "#9ca3af", ended: "#4b5563" };

export function TopBar() {
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const now = useStore((s) => s.now);
  const editing = useStore((s) => s.editing);
  const inboxOpen = useStore((s) => s.inboxOpen);
  const panel = useStore((s) => s.panel);
  const emAway = useStore((s) => s.settings?.emAway ?? false);
  const set = useStore((s) => s.set);
  const startEditing = useStore((s) => s.startEditing);

  const floors = office ? Object.values(office.floors).sort((a, b) => (a.endedAt ? 1 : 0) - (b.endedAt ? 1 : 0) || b.updatedAt - a.updatedAt) : [];
  const inboxCount = office?.inbox.length ?? 0;
  const toggleEditing = () => {
    const s = useStore.getState();
    if (!s.editing) return startEditing();
    if (s.dirty && !confirm("Discard unsaved office changes?")) return;
    s.stopEditing();
  };

  return (
    <header className="topbar">
      <div className="brand">
        <h1>Claude Office</h1>
        <p>Every Claude Code session is a floor with its own Tech Lead. You are the Engineering Manager across all floors.</p>
      </div>
      <nav className="floors">
        <button className="floor-tab new" onClick={() => set({ newFloorOpen: true })} disabled={editing} title="Open Claude Code in a terminal for a project">
          <span className="plus">+</span>
          <span className="floor-name">New floor</span>
          <span className="floor-sub">opens a terminal</span>
        </button>
        {floors.map((f) => {
          const act = floorActivity(office!, f.sessionId);
          const count = office!.inbox.filter((i) => i.sessionId === f.sessionId).length;
          const launching = f.launch?.state === "starting";
          const failed = f.launch?.state === "failed";
          const sub = failed
            ? "failed to start"
            : launching
              ? `starting in ${f.launch!.terminal}…`
              : act === "ended"
                ? `closed ${clockLabel(f.endedAt!, now)}`
                : act === "idle"
                  ? `quiet since ${timeAgo(f.updatedAt, now)}`
                  : act === "waiting"
                    ? "waiting for you"
                    : "working";
          return (
            <button key={f.sessionId} className={`floor-tab${f.sessionId === floorId ? " active" : ""}`} onClick={() => set({ floorId: f.sessionId, selectedAgent: null })} title={f.cwd}>
              <span className="dot" style={{ background: ACTIVITY_COLOR[act] }} />
              <span className="floor-name">{f.name}</span>
              {count > 0 && <span className="count">{count}</span>}
              <span className="floor-sub">{sub}</span>
            </button>
          );
        })}
      </nav>
      <div className="actions">
        <button className="icon-btn" title="Rotate left" onClick={() => cameraCommand("left")} disabled={editing}>⟲</button>
        <button className="icon-btn" title="Rotate right" onClick={() => cameraCommand("right")} disabled={editing}>⟳</button>
        <button className="icon-btn" title="Fit the office on screen" onClick={() => cameraCommand("fit")}>⤢</button>
        <button className={`btn${panel === "roster" ? " on" : ""}`} onClick={() => set({ panel: panel === "roster" ? "none" : "roster" })}>
          Roster
        </button>
        <button className={`btn${editing ? " on" : ""}`} onClick={toggleEditing}>
          {editing ? "Exit editor" : "Edit office"}
        </button>
        <button className={`btn${panel === "settings" ? " on" : ""}${emAway ? " away" : ""}`} onClick={() => set({ panel: panel === "settings" ? "none" : "settings" })}>
          {emAway ? "EM away" : "Settings"}
        </button>
        <button className={`btn inbox-btn${inboxOpen ? " on" : ""}`} onClick={() => set({ inboxOpen: !inboxOpen })} disabled={editing}>
          Inbox {inboxCount > 0 && <span className="count">{inboxCount}</span>}
        </button>
      </div>
    </header>
  );
}
