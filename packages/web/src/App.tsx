import { useEffect } from "react";
import { connect, token } from "./api.ts";
import { railUpdate } from "./rail.ts";
import { OfficeCanvas } from "./scene/Office.tsx";
import { closeDirectory, useStore } from "./store.ts";
import { AgentCard } from "./ui/AgentCard.tsx";
import { EditorOverlay, EditPanel } from "./ui/EditPanel.tsx";
import { FloorStrip } from "./ui/FloorStrip.tsx";
import { InboxColumn } from "./ui/Inbox.tsx";
import { answer, pruneHandBacks, shortcutTarget } from "./ui/inboxActions.ts";
import { NewFloorDialog } from "./ui/NewFloorDialog.tsx";
import { Directory } from "./ui/Directory.tsx";
import { SettingsPanel } from "./ui/Settings.tsx";
import { TopBar } from "./ui/TopBar.tsx";

export const THEME_KEY = "claude-office-theme";

export function App() {
  const connection = useStore((s) => s.connection);
  const receive = useStore((s) => s.receive);
  const set = useStore((s) => s.set);
  const editing = useStore((s) => s.editing);
  const panel = useStore((s) => s.panel);
  const toast = useStore((s) => s.toast);
  const newFloorOpen = useStore((s) => s.newFloorOpen);
  const theme = useStore((s) => s.settings?.theme);
  const inbox = useStore((s) => s.office?.inbox);
  const now = useStore((s) => s.now);

  useEffect(() => {
    if (!token) {
      set({ connection: "unauthorized" });
      return;
    }
    const conn = connect(receive, (status, attempt) => set({ connection: status, connAttempt: attempt }));
    set({ retry: conn.retry });
    return conn.stop;
  }, [receive, set]);

  // A local clock for "time ago" labels and fading finished agents.
  useEffect(() => {
    const t = setInterval(() => set({ now: Date.now() }), 1000);
    return () => clearInterval(t);
  }, [set]);

  // The theme lives on <html data-theme>; remember it so the next load doesn't flash the default.
  useEffect(() => {
    if (!theme) return;
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  // Open the inbox when a card arrives, fold it into the rail when it has been empty for a while.
  useEffect(() => {
    if (!inbox) return;
    const active = document.activeElement;
    // In the Directory a new card only peeks, so the editor never jumps; elsewhere it peeks while the EM types in Settings.
    const busy = useStore.getState().panel === "directory" || (!!active?.closest(".settings") && !!active.closest("input, textarea, select, [contenteditable]"));
    useStore.getState().setRail((r) => railUpdate(r, { ids: inbox.map((i) => i.id), now: Date.now(), busy }));
    pruneHandBacks(new Set(inbox.map((i) => i.id)));
  }, [inbox, now]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // Typing never triggers shortcuts. Esc still closes a layer from a switch, checkbox or slider.
      const field = target.closest("input, textarea, select, [contenteditable]");
      const toggle = target instanceof HTMLInputElement && ["checkbox", "radio", "range", "button"].includes(target.type);
      if (field && !(toggle && e.key === "Escape")) return;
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
        // Esc closes Settings first, then stops placing and clears the selection.
        if (e.key === "Escape") return s.panel === "settings" ? s.set({ panel: "none" }) : s.set({ tool: { kind: "select" }, selection: null });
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
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Inbox shortcuts: A approves, D denies the oldest card on this floor (or anywhere).
      if ((e.key === "a" || e.key === "d") && s.connection === "open") {
        const item = shortcutTarget(s.office, s.floorId, s.handBacks);
        if (item) void answer(item.id, { action: e.key === "a" ? "allow" : "deny" });
      }
      // Esc closes the top-most layer: a panel, then the agent card.
      if (e.key === "Escape") {
        if (s.panel === "directory") closeDirectory();
        else if (s.panel !== "none") s.set({ panel: "none" });
        else s.set({ selectedAgent: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (connection === "unauthorized") {
    return (
      <div className="splash">
        <h1>Claude Workspace</h1>
        <p>This page needs your private office link.</p>
        <p>
          In Claude Code run <code>/claude-office:office</code>, or in a terminal run <code>claude-office open</code>.
        </p>
      </div>
    );
  }

  return (
    <div className={`app${editing ? " editing" : ""}${connection === "closed" ? " offline" : ""}`}>
      <TopBar />
      <div className="stage">
        {panel === "directory" && !editing ? (
          <Directory />
        ) : (
          <main className="main-col">
            <FloorStrip />
            <div className="canvas-wrap">
              <OfficeCanvas />
              {editing ? <EditorOverlay /> : <AgentCard />}
            </div>
          </main>
        )}
        {/* The right column: Settings takes the inbox's (or the editor panel's) place while open. */}
        {panel === "settings" && <SettingsPanel />}
        {editing ? panel !== "settings" && <EditPanel /> : <InboxColumn />}
      </div>
      {newFloorOpen && <NewFloorDialog />}
      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
