import { useEffect } from "react";
import { api, connect, token } from "./api.ts";
import { OfficeCanvas } from "./scene/Office.tsx";
import { useStore } from "./store.ts";
import { AgentCard } from "./ui/AgentCard.tsx";
import { EditPanel } from "./ui/EditPanel.tsx";
import { FloorHeader } from "./ui/FloorHeader.tsx";
import { Inbox } from "./ui/Inbox.tsx";
import { NewFloorDialog } from "./ui/NewFloorDialog.tsx";
import { Roster } from "./ui/Roster.tsx";
import { SettingsPanel } from "./ui/Settings.tsx";
import { TopBar } from "./ui/TopBar.tsx";

export function App() {
  const connection = useStore((s) => s.connection);
  const receive = useStore((s) => s.receive);
  const set = useStore((s) => s.set);
  const editing = useStore((s) => s.editing);
  const panel = useStore((s) => s.panel);
  const inboxOpen = useStore((s) => s.inboxOpen);
  const toast = useStore((s) => s.toast);
  const hasFloors = useStore((s) => !!s.office && Object.keys(s.office.floors).length > 0);
  const loaded = useStore((s) => !!s.office);
  const newFloorOpen = useStore((s) => s.newFloorOpen);

  useEffect(() => {
    if (!token) {
      set({ connection: "unauthorized" });
      return;
    }
    return connect(receive, (status) => set({ connection: status }));
  }, [receive, set]);

  // A local clock for "time ago" labels and fading finished agents.
  useEffect(() => {
    const t = setInterval(() => set({ now: Date.now() }), 1000);
    return () => clearInterval(t);
  }, [set]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      const s = useStore.getState();
      if (s.editing) {
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === "z") {
          e.preventDefault();
          return e.shiftKey ? s.redo() : s.undo();
        }
        if (mod && e.key.toLowerCase() === "y") {
          e.preventDefault();
          return s.redo();
        }
        if (e.key === "Escape") return s.set({ tool: { kind: "select" }, selection: null });
        const sel = s.selection;
        if (!sel) return;
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          s.editDraft((l) =>
            sel.kind === "room" ? { ...l, rooms: l.rooms.filter((r) => r.id !== sel.id) } : { ...l, furniture: l.furniture.filter((f) => f.id !== sel.id) },
          );
          s.set({ selection: null });
        }
        if (e.key.toLowerCase() === "r" && sel.kind === "furniture") {
          s.editDraft((l) => ({ ...l, furniture: l.furniture.map((f) => (f.id === sel.id ? { ...f, rot: (f.rot + (e.shiftKey ? 3 : 1)) % 4 } : f)) }));
        }
        return;
      }
      // Inbox shortcuts: A approves, D denies the oldest card on this floor (or anywhere).
      if ((e.key === "a" || e.key === "d") && s.office?.inbox.length) {
        const item = s.office.inbox.find((i) => i.sessionId === s.floorId && i.kind === "permission") ?? s.office.inbox.find((i) => i.kind === "permission");
        if (!item) return;
        api(`inbox/${item.id}`, { body: { action: e.key === "a" ? "allow" : "deny" } }).catch((err) => s.notify(err.message, "error"));
      }
      if (e.key === "Escape") s.set({ selectedAgent: null, panel: "none" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (connection === "unauthorized") {
    return (
      <div className="splash">
        <h1>Claude Office</h1>
        <p>This page needs your private office link.</p>
        <p>
          In Claude Code run <code>/claude-office:office</code>, or in a terminal run <code>claude-office open</code>.
        </p>
      </div>
    );
  }

  return (
    <div className={`app${editing ? " editing" : ""}`}>
      <TopBar />
      <main className="stage">
        <FloorHeader />
        <div className="canvas-wrap">
          <OfficeCanvas />
          {loaded && !hasFloors && !editing && (
            <div className="empty-hint">
              <strong>No floors yet.</strong>
              <p>
                <button className="btn primary" onClick={() => set({ newFloorOpen: true })}>+ New floor</button> opens Claude Code in a terminal for one of your projects.
              </p>
              <span className="muted small">
                Sessions you start yourself show up too, for example <code>claude --agent claude-office:tech-lead</code>.
              </span>
            </div>
          )}
          <AgentCard />
          {connection !== "open" && <div className="conn-banner">{connection === "connecting" ? "Connecting to the office…" : "Office server is offline. Reconnecting…"}</div>}
        </div>
        {editing && <EditPanel />}
        {inboxOpen && !editing && <Inbox />}
      </main>
      {panel === "roster" && <Roster />}
      {panel === "settings" && <SettingsPanel />}
      {newFloorOpen && <NewFloorDialog />}
      {toast && <div className={`toast ${toast.kind}`}>{toast.text}</div>}
    </div>
  );
}
