// Office editor (design 4c): tools and the furniture palette float over the canvas; the right panel
// holds the layout actions (rare ones in ⋯) and the properties of what is selected.
import { useEffect, useRef, useState } from "react";
import { COLOR_HEX, createDefaultLayout, FURNITURE_TYPES, ROOM_KINDS, roomContains, type Furniture, type Layout, type Room } from "@claude-office/shared";
import { api } from "../api.ts";
import { seatHint } from "../editorView.ts";
import { FURNITURE_INFO } from "../scene/Furniture.tsx";
import { useStore } from "../store.ts";
import { Picker, type PickerGroup } from "./Capabilities.tsx";
import { Dropdown } from "./Dropdown.tsx";

const BUILTIN_ROLES: Record<string, string> = { explore: "Explore", plan: "Plan", "general-purpose": "General purpose", "claude-code-guide": "Claude Code guide" };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "layout";

/** Tools (top left) and the furniture palette (bottom left), over the canvas. */
export function EditorOverlay() {
  const tool = useStore((s) => s.tool);
  const view = useStore((s) => s.view);
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const { set, undo, redo } = useStore.getState();
  return (
    <>
      <div className="ed-toolbar" role="toolbar" aria-label="Editor tools">
        <button className={tool.kind === "select" ? "on" : ""} aria-pressed={tool.kind === "select"} onClick={() => set({ tool: { kind: "select" } })}>
          Select / move
        </button>
        <button className={tool.kind === "draw-room" ? "on" : ""} aria-pressed={tool.kind === "draw-room"} onClick={() => set({ tool: { kind: "draw-room" }, selection: null })}>
          Draw room
        </button>
        <button onClick={() => set({ view: view === "top" ? "iso" : "top" })}>{view === "top" ? "3D view" : "Top view"}</button>
        <button disabled={!past} onClick={undo} title="Ctrl+Z">
          <span aria-hidden>⟲</span> Undo
        </button>
        <button disabled={!future} onClick={redo} title="Ctrl+Y">
          <span aria-hidden>⟳</span> Redo
        </button>
      </div>
      <div className="ed-palette" role="group" aria-labelledby="ed-palette-label">
        <div className="ed-palette-label" id="ed-palette-label">
          FURNITURE · CLICK TO PLACE
        </div>
        <div className="ed-palette-grid">
          {FURNITURE_TYPES.map((t) => {
            const on = tool.kind === "place" && tool.type === t;
            return (
              <button key={t} className={on ? "on" : ""} aria-pressed={on} title={on ? "Click the floor to place · Esc stops placing" : undefined} onClick={() => set(on ? { tool: { kind: "select" } } : { tool: { kind: "place", type: t }, selection: null })}>
                {FURNITURE_INFO[t].label}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

export function EditPanel() {
  const draft = useStore((s) => s.draft)!;
  const selection = useStore((s) => s.selection);
  const room = selection?.kind === "room" ? draft.rooms.find((r) => r.id === selection.id) : undefined;
  const item = selection?.kind === "furniture" ? draft.furniture.find((f) => f.id === selection.id) : undefined;
  return (
    <aside className="edit-panel" aria-label="Office editor">
      <LayoutBlock />
      {room ? <RoomProps key={room.id} room={room} /> : item ? <FurnitureProps id={item.id} /> : <NothingSelected />}
    </aside>
  );
}

function LayoutBlock() {
  const draft = useStore((s) => s.draft)!;
  const layouts = useStore((s) => s.layouts);
  const activeLayoutId = useStore((s) => s.activeLayoutId);
  const dirty = useStore((s) => s.dirty);
  const { set, editDraft, notify } = useStore.getState();
  const fileInput = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(false);
  const [naming, setNaming] = useState<null | { mode: "save-as" | "rename"; value: string }>(null);
  const saved = layouts.some((l) => l.id === draft.id);

  const save = async (layout: Layout = draft) => {
    try {
      await api(`layouts/${layout.id}`, { method: "PUT", body: layout });
      set({ dirty: false, draft: layout, saved: structuredClone(layout), savedDepth: useStore.getState().past.length });
      if (layout.id !== activeLayoutId && confirm(`Use "${layout.name}" as the office for every floor?`)) await api("settings", { method: "PUT", body: { activeLayoutId: layout.id } });
      notify(`Saved "${layout.name}".`);
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  const switchTo = (id: string) => {
    if (dirty && !confirm("Discard unsaved changes?")) return;
    const l = layouts.find((x) => x.id === id);
    if (l) set({ draft: structuredClone(l), saved: structuredClone(l), past: [], future: [], dirty: false, savedDepth: 0, selection: null });
  };
  const finishNaming = () => {
    if (!naming) return;
    const name = naming.value.trim();
    if (!name) return;
    if (naming.mode === "rename") editDraft((l) => ({ ...l, name }));
    else {
      let id = slug(name);
      while (layouts.some((l) => l.id === id)) id = `${slug(name)}-${Math.random().toString(36).slice(2, 5)}`;
      void save({ ...draft, id, name });
    }
    setNaming(null);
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
      set({ draft: { ...l, id, version: 1, name: l.name || id }, saved: null, past: [draft], future: [], dirty: true, savedDepth: 0, selection: null });
      notify(`Imported "${l.name}". Save it to keep it.`);
    } catch (e) {
      notify(`Import failed: ${(e as Error).message}`, "error");
    }
  };

  const items: Array<{ label: string; run: () => void; danger?: boolean } | false> = [
    { label: "Rename…", run: () => setNaming({ mode: "rename", value: draft.name }) },
    { label: "Export", run: exportJson },
    { label: "Import…", run: () => fileInput.current?.click() },
    draft.id !== activeLayoutId && saved && { label: "Use this layout", run: () => void api("settings", { method: "PUT", body: { activeLayoutId: draft.id } }).then(() => notify("Layout in use.")) },
    draft.id === "default" && { label: "Factory reset", run: () => confirm("Replace the default office with the original layout?") && set({ draft: createDefaultLayout(), dirty: true, past: [draft], selection: null }) },
    draft.id !== "default" && saved && { label: "Delete layout", danger: true, run: () => confirm(`Delete "${draft.name}"?`) && void api(`layouts/${draft.id}`, { method: "DELETE" }).then(() => switchTo("default")) },
  ];

  return (
    <section className="ed-layout">
      <div className="ed-layout-row">
        <Dropdown
          label="Office layout"
          value={draft.id}
          onChange={switchTo}
          options={[
            ...(saved ? [] : [{ value: draft.id, label: draft.name, note: "unsaved" }]),
            ...layouts.map((l) => ({ value: l.id, label: l.id === draft.id ? draft.name : l.name, tag: l.id === activeLayoutId ? { text: "in use", color: "var(--info-text)" } : undefined })),
          ]}
        />
        <MoreMenu open={menu} setOpen={setMenu} items={items.filter((x) => x !== false)} />
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
      </div>
      {naming ? (
        <form
          className="ed-naming"
          onSubmit={(e) => {
            e.preventDefault();
            finishNaming();
          }}
        >
          <input autoFocus aria-label={naming.mode === "rename" ? "Layout name" : "Name for the new layout"} value={naming.value} onChange={(e) => setNaming({ ...naming, value: e.target.value })} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setNaming(null))} />
          <button className="btn primary" disabled={!naming.value.trim()}>
            {naming.mode === "rename" ? "Rename" : "Save copy"}
          </button>
          <button type="button" className="link-btn" onClick={() => setNaming(null)}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="btn-row">
          <button className="btn primary" disabled={!dirty} onClick={() => save()}>
            Save{dirty ? " *" : ""}
          </button>
          <button className="btn" onClick={() => setNaming({ mode: "save-as", value: `${draft.name} copy` })}>
            Save as new
          </button>
          <button className="link-btn" disabled={!dirty} onClick={() => (saved ? switchTo(draft.id) : switchTo(activeLayoutId))}>
            Discard
          </button>
        </div>
      )}
    </section>
  );
}

function MoreMenu({ open, setOpen, items }: { open: boolean; setOpen: (b: boolean) => void; items: Array<{ label: string; run: () => void; danger?: boolean }> }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", onDown);
    (box.current?.querySelector('[role="menuitem"]') as HTMLElement | null)?.focus();
    return () => window.removeEventListener("mousedown", onDown);
  }, [open, setOpen]);
  return (
    <div
      className="menu-wrap"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          (box.current?.querySelector("button") as HTMLElement | null)?.focus();
        }
        if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          const all = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
          const i = all.indexOf(document.activeElement as HTMLElement);
          all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
        }
      }}
    >
      <button className="btn icon-more" aria-label="More layout actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        ⋯
      </button>
      {open && (
        <div className="menu right" role="menu">
          {items.map((i) => (
            <button
              key={i.label}
              role="menuitem"
              className={i.danger ? "danger" : ""}
              onClick={() => {
                setOpen(false);
                i.run();
              }}
            >
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NothingSelected() {
  return (
    <section className="ed-none">
      <p className="muted small">Click a room or a piece of furniture to change it, or pick something from the palette to place it.</p>
      <p className="muted small">
        Desks are seats: agents sit at the desks of their room. <kbd>R</kbd> rotates, <kbd>Delete</kbd> removes, <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes.
      </p>
    </section>
  );
}

function RoomProps({ room }: { room: Room }) {
  const roster = useStore((s) => s.roster);
  const draft = useStore((s) => s.draft)!;
  const { editDraft, set } = useStore.getState();
  const [adding, setAdding] = useState(false);
  const patch = (p: Partial<Room>, record = false) => editDraft((l) => ({ ...l, rooms: l.rooms.map((r) => (r.id === room.id ? { ...r, ...p } : r)) }), record);
  const agents = Object.values(roster?.resolved ?? {}).filter((r) => !r.abstract);
  const nameOf = (id: string) => (id === "*" ? "Everyone without a room" : (roster?.resolved[id]?.displayName ?? BUILTIN_ROLES[id] ?? id));
  const colorOf = (id: string) => {
    const r = roster?.resolved[id];
    return r ? (r.avatar.shirt ?? (r.color ? COLOR_HEX[r.color] : "#64748b")) : "#64748b";
  };
  const toggleRole = (id: string, on: boolean) => patch({ roles: on ? [...room.roles.filter((x) => x !== id), id] : room.roles.filter((x) => x !== id) }, true);
  const groups: PickerGroup[] = [
    { name: "Your agents", items: agents.map((a) => ({ value: a.id, label: a.displayName })) },
    { name: "Claude Code's own", items: Object.entries(BUILTIN_ROLES).map(([value, label]) => ({ value, label })) },
    { name: "Others", items: [{ value: "*", label: "Everyone without a room" }] },
  ];

  return (
    <section className="ed-room">
      <h3>
        ROOM{" "}
        <span className="dims">
          x{room.x}·z{room.z}·{room.w}×{room.d}
        </span>
      </h3>
      <div className="ed-grid two">
        <label>
          Name
          <input value={room.name} onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <label>
          Subtitle
          <input value={room.subtitle ?? ""} onChange={(e) => patch({ subtitle: e.target.value || undefined })} placeholder="on demand" />
        </label>
        <label>
          Kind
          <select value={room.kind} onChange={(e) => patch({ kind: e.target.value as Room["kind"] }, true)}>
            {ROOM_KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <div className="ed-swatches">
          <span>Floor · walls</span>
          <div>
            <input type="color" aria-label="Floor colour" value={room.floorColor} onChange={(e) => patch({ floorColor: e.target.value })} />
            <input type="color" aria-label="Wall colour" value={room.wallColor ?? "#3d4757"} onChange={(e) => patch({ wallColor: e.target.value })} />
          </div>
        </div>
      </div>
      <div className="ed-grid four">
        {(["x", "z", "w", "d"] as const).map((k) => (
          <label key={k}>
            {k === "w" ? "width" : k === "d" ? "depth" : k}
            <input type="number" step={1} min={k === "w" || k === "d" ? 2 : 0} value={room[k]} onChange={(e) => patch({ [k]: Math.max(k === "w" || k === "d" ? 2 : 0, Math.round(Number(e.target.value))) } as Partial<Room>, true)} />
          </label>
        ))}
      </div>
      <div className="ed-roles">
        <span className="lbl">Who sits here</span>
        <div className="cap-chips">
          {room.roles.map((r) => (
            <span key={r} className="cap-chip own role-chip">
              <i style={{ background: colorOf(r) }} />
              {nameOf(r)}
              <button type="button" className="x" aria-label={`Remove ${nameOf(r)} from this room`} onClick={() => toggleRole(r, false)}>
                ×
              </button>
            </span>
          ))}
          <span className="cap-add-wrap">
            <button type="button" className="link-btn cap-add" aria-expanded={adding} onClick={() => setAdding(!adding)}>
              + Add role
            </button>
            {adding && <Picker groups={groups} isOn={(v) => room.roles.includes(v)} onToggle={toggleRole} empty="No agents yet." format={nameOf} onClose={() => setAdding(false)} />}
          </span>
        </div>
        <p className="muted small">{seatHint(room, draft, nameOf)}</p>
      </div>
      <div className="btn-row">
        <button className="btn danger" onClick={() => (editDraft((l) => ({ ...l, rooms: l.rooms.filter((r) => r.id !== room.id) })), set({ selection: null }))}>
          Delete room
        </button>
        <button className="btn danger" onClick={() => (editDraft((l) => ({ ...l, rooms: l.rooms.filter((r) => r.id !== room.id), furniture: l.furniture.filter((f) => !roomContains(room, f.x, f.z)) })), set({ selection: null }))}>
          Delete with furniture
        </button>
      </div>
    </section>
  );
}

function FurnitureProps({ id }: { id: string }) {
  const item = useStore((s) => s.draft?.furniture.find((f) => f.id === id));
  const { editDraft, set } = useStore.getState();
  if (!item) return null;
  const update = (fn: (f: Furniture) => Furniture, record = true) => editDraft((l) => ({ ...l, furniture: l.furniture.map((f) => (f.id === id ? fn(f) : f)) }), record);
  return (
    <section className="ed-item">
      <h3>
        FURNITURE <span className="dims">{FURNITURE_INFO[item.type].label}</span>
      </h3>
      <div className="btn-row">
        <button className="btn" onClick={() => update((f) => ({ ...f, rot: (f.rot + 3) % 4 }))}>
          <span aria-hidden>⟲</span> Rotate
        </button>
        <button className="btn" onClick={() => update((f) => ({ ...f, rot: (f.rot + 1) % 4 }))}>
          Rotate <span aria-hidden>⟳</span>
        </button>
        <button className="btn danger" onClick={() => (editDraft((l) => ({ ...l, furniture: l.furniture.filter((f) => f.id !== id) })), set({ selection: null }))}>
          Delete
        </button>
      </div>
      {(item.type === "sofa" || item.type === "rug") && (
        <label className="ed-colour">
          Colour
          <input type="color" value={item.color ?? (item.type === "rug" ? "#7c2d12" : "#475569")} onChange={(e) => update((f) => ({ ...f, color: e.target.value }), false)} />
        </label>
      )}
      {item.type === "desk" && <p className="muted small">A desk is a seat: an agent of this room sits behind it.</p>}
    </section>
  );
}
