import { useRef } from "react";
import { createDefaultLayout, FURNITURE_TYPES, ROOM_KINDS, roomContains, type Layout, type Room } from "@claude-office/shared";
import { api } from "../api.ts";
import { FURNITURE_INFO } from "../scene/Furniture.tsx";
import { useStore } from "../store.ts";

const BUILTIN_ROLES = ["explore", "plan", "general-purpose", "claude-code-guide"];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "layout";

export function EditPanel() {
  const draft = useStore((s) => s.draft)!;
  const layouts = useStore((s) => s.layouts);
  const activeLayoutId = useStore((s) => s.activeLayoutId);
  const tool = useStore((s) => s.tool);
  const selection = useStore((s) => s.selection);
  const dirty = useStore((s) => s.dirty);
  const view = useStore((s) => s.view);
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const { set, editDraft, undo, redo, notify } = useStore.getState();
  const fileInput = useRef<HTMLInputElement>(null);

  const save = async (layout: Layout = draft) => {
    try {
      await api(`layouts/${layout.id}`, { method: "PUT", body: layout });
      set({ dirty: false, draft: layout, savedDepth: useStore.getState().past.length });
      if (layout.id !== activeLayoutId && confirm(`Use "${layout.name}" as the office for every floor?`)) await api("settings", { method: "PUT", body: { activeLayoutId: layout.id } });
      notify(`Saved "${layout.name}".`);
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  const switchTo = (id: string) => {
    if (dirty && !confirm("Discard unsaved changes?")) return;
    const l = layouts.find((x) => x.id === id);
    if (l) set({ draft: structuredClone(l), past: [], future: [], dirty: false, savedDepth: 0, selection: null });
  };
  const saveAsNew = () => {
    const name = prompt("Name for the new office layout", `${draft.name} copy`);
    if (!name) return;
    let id = slug(name);
    while (layouts.some((l) => l.id === id)) id = `${slug(name)}-${Math.random().toString(36).slice(2, 5)}`;
    void save({ ...draft, id, name });
  };
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${draft.id}.office.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importJson = async (file: File) => {
    try {
      const l = JSON.parse(await file.text()) as Layout;
      if (!Array.isArray(l.rooms) || !Array.isArray(l.furniture)) throw new Error("not a Claude Office layout file");
      let id = slug(l.id || l.name || file.name);
      while (layouts.some((x) => x.id === id)) id = `${id}-${Math.random().toString(36).slice(2, 5)}`;
      set({ draft: { ...l, id, version: 1, name: l.name || id }, past: [draft], future: [], dirty: true, savedDepth: 0, selection: null });
      notify(`Imported "${l.name}". Save it to keep it.`);
    } catch (e) {
      notify(`Import failed: ${(e as Error).message}`, "error");
    }
  };

  const room = selection?.kind === "room" ? draft.rooms.find((r) => r.id === selection.id) : undefined;
  const item = selection?.kind === "furniture" ? draft.furniture.find((f) => f.id === selection.id) : undefined;

  return (
    <aside className="edit-panel">
      <section>
        <h3>Office layout</h3>
        <select value={draft.id} onChange={(e) => switchTo(e.target.value)}>
          {layouts.some((l) => l.id === draft.id) ? null : <option value={draft.id}>{draft.name} (unsaved)</option>}
          {layouts.map((l) => (
            <option key={l.id} value={l.id}>{l.name}{l.id === activeLayoutId ? " (in use)" : ""}</option>
          ))}
        </select>
        <input value={draft.name} onChange={(e) => editDraft((l) => ({ ...l, name: e.target.value }), false)} />
        <div className="btn-row">
          <button className="btn primary" disabled={!dirty} onClick={() => save()}>Save{dirty ? " *" : ""}</button>
          <button className="btn" onClick={saveAsNew}>Save as new</button>
          <button className="btn" disabled={!dirty} onClick={() => switchTo(draft.id)}>Discard</button>
        </div>
        <div className="btn-row">
          <button className="btn" disabled={!past} onClick={undo} title="Ctrl+Z">Undo</button>
          <button className="btn" disabled={!future} onClick={redo} title="Ctrl+Y">Redo</button>
          <button className="btn" onClick={exportJson}>Export</button>
          <button className="btn" onClick={() => fileInput.current?.click()}>Import</button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
        </div>
        <div className="btn-row">
          {draft.id !== activeLayoutId && layouts.some((l) => l.id === draft.id) && (
            <button className="btn" onClick={() => api("settings", { method: "PUT", body: { activeLayoutId: draft.id } }).then(() => notify("Layout in use."))}>Use this layout</button>
          )}
          {draft.id === "default" && (
            <button className="btn ghost" onClick={() => confirm("Replace the default office with the original layout?") && set({ draft: createDefaultLayout(), dirty: true, past: [draft], selection: null })}>Factory reset</button>
          )}
          {draft.id !== "default" && layouts.some((l) => l.id === draft.id) && (
            <button className="btn danger" onClick={() => confirm(`Delete "${draft.name}"?`) && api(`layouts/${draft.id}`, { method: "DELETE" }).then(() => switchTo("default"))}>Delete</button>
          )}
        </div>
      </section>

      <section>
        <h3>Tools</h3>
        <div className="btn-row">
          <button className={`btn${tool.kind === "select" ? " on" : ""}`} onClick={() => set({ tool: { kind: "select" } })}>Select / move</button>
          <button className={`btn${tool.kind === "draw-room" ? " on" : ""}`} onClick={() => set({ tool: { kind: "draw-room" }, selection: null })}>Draw room</button>
          <button className="btn" onClick={() => set({ view: view === "top" ? "iso" : "top" })}>{view === "top" ? "3D view" : "Top view"}</button>
        </div>
        <div className="palette">
          {FURNITURE_TYPES.map((t) => (
            <button key={t} className={`pal${tool.kind === "place" && tool.type === t ? " on" : ""}`} onClick={() => set({ tool: { kind: "place", type: t }, selection: null })}>
              {FURNITURE_INFO[t].label}
            </button>
          ))}
        </div>
        <p className="muted small">Click to place furniture · drag to move · R rotates · Delete removes · Esc stops placing. Desks are seats: agents sit at the desks of their room.</p>
      </section>

      {room && <RoomProps room={room} />}
      {item && (
        <section>
          <h3>{FURNITURE_INFO[item.type].label}</h3>
          <div className="btn-row">
            <button className="btn" onClick={() => editDraft((l) => ({ ...l, furniture: l.furniture.map((f) => (f.id === item.id ? { ...f, rot: (f.rot + 3) % 4 } : f)) }))}>⟲ Rotate</button>
            <button className="btn" onClick={() => editDraft((l) => ({ ...l, furniture: l.furniture.map((f) => (f.id === item.id ? { ...f, rot: (f.rot + 1) % 4 } : f)) }))}>Rotate ⟳</button>
            <button className="btn danger" onClick={() => (editDraft((l) => ({ ...l, furniture: l.furniture.filter((f) => f.id !== item.id) })), set({ selection: null }))}>Delete</button>
          </div>
          {(item.type === "sofa" || item.type === "rug") && (
            <label className="inline">Colour <input type="color" value={item.color ?? (item.type === "rug" ? "#7c2d12" : "#475569")} onChange={(e) => editDraft((l) => ({ ...l, furniture: l.furniture.map((f) => (f.id === item.id ? { ...f, color: e.target.value } : f)) }), false)} /></label>
          )}
        </section>
      )}
    </aside>
  );
}

function RoomProps({ room }: { room: Room }) {
  const roster = useStore((s) => s.roster);
  const { editDraft, set } = useStore.getState();
  const patch = (p: Partial<Room>, record = false) => editDraft((l) => ({ ...l, rooms: l.rooms.map((r) => (r.id === room.id ? { ...r, ...p } : r)) }), record);
  const roles = [
    ...Object.values(roster?.resolved ?? {}).filter((r) => !r.abstract).map((r) => ({ id: r.id, name: r.displayName })),
    ...BUILTIN_ROLES.map((id) => ({ id, name: `${id} (built-in)` })),
    { id: "*", name: "Everyone without a room" },
  ];
  const toggleRole = (id: string, on: boolean) => patch({ roles: on ? [...room.roles.filter((x) => x !== id), id] : room.roles.filter((x) => x !== id) }, true);
  return (
    <section>
      <h3>Room</h3>
      <label>Name<input value={room.name} onChange={(e) => patch({ name: e.target.value })} /></label>
      <label>Subtitle<input value={room.subtitle ?? ""} onChange={(e) => patch({ subtitle: e.target.value || undefined })} placeholder="on demand" /></label>
      <div className="row2">
        <label>Kind<select value={room.kind} onChange={(e) => patch({ kind: e.target.value as Room["kind"] }, true)}>{ROOM_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
        <label className="inline">Floor <input type="color" value={room.floorColor} onChange={(e) => patch({ floorColor: e.target.value })} /></label>
        <label className="inline">Walls <input type="color" value={room.wallColor ?? "#3d4757"} onChange={(e) => patch({ wallColor: e.target.value })} /></label>
      </div>
      <div className="row4">
        {(["x", "z", "w", "d"] as const).map((k) => (
          <label key={k}>{k === "w" ? "width" : k === "d" ? "depth" : k}<input type="number" step={1} min={k === "w" || k === "d" ? 2 : 0} value={room[k]} onChange={(e) => patch({ [k]: Math.max(k === "w" || k === "d" ? 2 : 0, Math.round(Number(e.target.value))) } as Partial<Room>, true)} /></label>
        ))}
      </div>
      <div className="roles">
        <span className="lbl">Who sits here</span>
        {roles.map((r) => (
          <label key={r.id}><input type="checkbox" checked={room.roles.includes(r.id)} onChange={(e) => toggleRole(r.id, e.target.checked)} /> {r.name}</label>
        ))}
      </div>
      <div className="btn-row">
        <button className="btn danger" onClick={() => (editDraft((l) => ({ ...l, rooms: l.rooms.filter((r) => r.id !== room.id) })), set({ selection: null }))}>Delete room</button>
        <button className="btn danger" onClick={() => (editDraft((l) => ({ ...l, rooms: l.rooms.filter((r) => r.id !== room.id), furniture: l.furniture.filter((f) => !roomContains(room, f.x, f.z)) })), set({ selection: null }))}>Delete with furniture</button>
      </div>
    </section>
  );
}
