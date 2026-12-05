// Room editor input. Pointer events are read from the canvas and hit-tested against the layout data
// (rooms, furniture, corner handles) after projecting onto the floor plane, which keeps dragging simple.
import { useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { roomContains, type Furniture, type Layout, type Room } from "@claude-office/shared";
import { useStore } from "../store.ts";
import { Box } from "./parts.tsx";
import { FurnitureItem, hitFurniture, FURNITURE_INFO } from "./Furniture.tsx";
import { roomCorners } from "./Room.tsx";

const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.08);
const snap = (v: number, step: number) => Math.round(v / step) * step;
const ROOM_COLORS = ["#2a3441", "#26313a", "#2d3a33", "#3b3324", "#33293d", "#2b3540"];
let counter = 0;
const newId = (prefix: string, layout: Layout) => {
  const taken = new Set([...layout.rooms.map((r) => r.id), ...layout.furniture.map((f) => f.id)]);
  let id = "";
  do id = `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}`;
  while (taken.has(id));
  return id;
};

type Drag =
  | { kind: "furniture"; id: string; dx: number; dz: number }
  | { kind: "room"; id: string; startX: number; startZ: number; origin: Room; furniture: Furniture[] }
  | { kind: "resize"; id: string; corner: number; origin: Room }
  | { kind: "draw"; x0: number; z0: number };

export function Editor() {
  const { camera, gl } = useThree();
  const draft = useStore((s) => s.draft);
  const tool = useStore((s) => s.tool);
  const selection = useStore((s) => s.selection);
  const [hover, setHover] = useState<{ x: number; z: number } | null>(null);
  const [drawRect, setDrawRect] = useState<{ x: number; z: number; w: number; d: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const drawRef = useRef<{ x: number; z: number; w: number; d: number } | null>(null);
  const showDraw = (r: typeof drawRef.current) => {
    drawRef.current = r;
    setDrawRect(r);
  };

  useEffect(() => {
    const el = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ground = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const p = new THREE.Vector3();
      return raycaster.ray.intersectPlane(FLOOR, p) ? p : null;
    };

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const p = ground(e);
      const st = useStore.getState();
      const layout = st.draft;
      if (!p || !layout) return;
      const t = st.tool;
      if (t.kind === "place") {
        const item: Furniture = { id: newId("f", layout), type: t.type, x: snap(p.x, 0.25), z: snap(p.z, 0.25), rot: 0 };
        st.editDraft((l) => ({ ...l, furniture: [...l.furniture, item] }));
        st.set({ selection: { kind: "furniture", id: item.id } });
        return;
      }
      if (t.kind === "draw-room") {
        drag.current = { kind: "draw", x0: snap(p.x, 1), z0: snap(p.z, 1) };
        showDraw({ x: snap(p.x, 1), z: snap(p.z, 1), w: 0, d: 0 });
        el.setPointerCapture(e.pointerId);
        return;
      }
      // Select tool: corner handles of the selected room, then furniture (smallest first), then rooms.
      const sel = st.selection;
      if (sel?.kind === "room") {
        const r = layout.rooms.find((x) => x.id === sel.id);
        const corner = r ? roomCorners(r).findIndex(([cx, cz]) => Math.hypot(cx - p.x, cz - p.z) < 0.45) : -1;
        if (r && corner >= 0) {
          st.checkpoint();
          drag.current = { kind: "resize", id: r.id, corner, origin: r };
          el.setPointerCapture(e.pointerId);
          return;
        }
      }
      const hits = layout.furniture
        .filter((f) => hitFurniture(f, p.x, p.z))
        .sort((a, b) => area(a) - area(b));
      if (hits[0]) {
        const f = hits[0];
        st.checkpoint();
        st.set({ selection: { kind: "furniture", id: f.id } });
        drag.current = { kind: "furniture", id: f.id, dx: f.x - p.x, dz: f.z - p.z };
        el.setPointerCapture(e.pointerId);
        return;
      }
      const room = [...layout.rooms].reverse().find((r) => roomContains(r, p.x, p.z));
      if (room) {
        st.checkpoint();
        st.set({ selection: { kind: "room", id: room.id } });
        drag.current = {
          kind: "room",
          id: room.id,
          startX: p.x,
          startZ: p.z,
          origin: room,
          furniture: layout.furniture.filter((f) => roomContains(room, f.x, f.z)),
        };
        el.setPointerCapture(e.pointerId);
        return;
      }
      st.set({ selection: null });
    };

    const move = (e: PointerEvent) => {
      const p = ground(e);
      if (!p) return;
      const st = useStore.getState();
      if (st.tool.kind === "place") setHover({ x: snap(p.x, 0.25), z: snap(p.z, 0.25) });
      const d = drag.current;
      if (!d) return;
      if (d.kind === "furniture") {
        const x = snap(p.x + d.dx, 0.25);
        const z = snap(p.z + d.dz, 0.25);
        st.editDraft((l) => ({ ...l, furniture: l.furniture.map((f) => (f.id === d.id && (f.x !== x || f.z !== z) ? { ...f, x, z } : f)) }), false);
      } else if (d.kind === "room") {
        const dx = snap(p.x - d.startX, 1);
        const dz = snap(p.z - d.startZ, 1);
        const moved = new Map(d.furniture.map((f) => [f.id, { ...f, x: f.x + dx, z: f.z + dz }]));
        st.editDraft(
          (l) => ({
            ...l,
            rooms: l.rooms.map((r) => (r.id === d.id ? { ...r, x: d.origin.x + dx, z: d.origin.z + dz } : r)),
            furniture: l.furniture.map((f) => moved.get(f.id) ?? f),
          }),
          false,
        );
      } else if (d.kind === "resize") {
        const o = d.origin;
        let x1 = o.x;
        let z1 = o.z;
        let x2 = o.x + o.w;
        let z2 = o.z + o.d;
        const sx = snap(p.x, 1);
        const sz = snap(p.z, 1);
        if (d.corner === 0 || d.corner === 2) x1 = Math.min(sx, x2 - 2);
        else x2 = Math.max(sx, x1 + 2);
        if (d.corner === 0 || d.corner === 1) z1 = Math.min(sz, z2 - 2);
        else z2 = Math.max(sz, z1 + 2);
        st.editDraft((l) => ({ ...l, rooms: l.rooms.map((r) => (r.id === d.id ? { ...r, x: x1, z: z1, w: x2 - x1, d: z2 - z1 } : r)) }), false);
      } else if (d.kind === "draw") {
        const x2 = snap(p.x, 1);
        const z2 = snap(p.z, 1);
        showDraw({ x: Math.min(d.x0, x2), z: Math.min(d.z0, z2), w: Math.abs(x2 - d.x0), d: Math.abs(z2 - d.z0) });
      }
    };

    const up = (e: PointerEvent) => {
      const d = drag.current;
      drag.current = null;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      if (d?.kind === "draw") {
        const rect = drawRef.current;
        showDraw(null);
        const st = useStore.getState();
        if (rect && rect.w >= 2 && rect.d >= 2 && st.draft) {
          const room: Room = {
            id: newId("room", st.draft),
            name: "New Room",
            kind: "work",
            ...rect,
            floorColor: ROOM_COLORS[st.draft.rooms.length % ROOM_COLORS.length],
            roles: [],
          };
          st.editDraft((l) => ({ ...l, rooms: [...l.rooms, room], width: Math.max(l.width, room.x + room.w), depth: Math.max(l.depth, room.z + room.d) }));
          st.set({ selection: { kind: "room", id: room.id }, tool: { kind: "select" } });
        }
      } else if (d?.kind === "room" || d?.kind === "resize") {
        // Grow the office if a room now reaches past its edge.
        useStore.getState().editDraft((l) => {
          const w = Math.max(...l.rooms.map((r) => r.x + r.w), 4);
          const dd = Math.max(...l.rooms.map((r) => r.z + r.d), 4);
          return w === l.width && dd === l.depth ? l : { ...l, width: Math.max(l.width, w), depth: Math.max(l.depth, dd) };
        }, false);
      }
      if (d && d.kind !== "draw") useStore.getState().endGesture();
    };

    const leave = () => setHover(null);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointerleave", leave);
    };
  }, [camera, gl]);

  if (!draft) return null;
  const selectedItem = selection?.kind === "furniture" ? draft.furniture.find((f) => f.id === selection.id) : undefined;
  return (
    <group>
      <gridHelper args={[Math.max(draft.width, draft.depth) + 8, Math.max(draft.width, draft.depth) + 8, "#334155", "#1e293b"]} position={[draft.width / 2, 0.005, draft.depth / 2]} />
      {selectedItem && <SelectionMarker item={selectedItem} />}
      {tool.kind === "place" && hover && (
        <group>
          <FurnitureItem item={{ id: "ghost", type: tool.type, x: hover.x, z: hover.z, rot: 0 }} />
          <Box size={[FURNITURE_INFO[tool.type].footprint[0] * 2, 0.02, FURNITURE_INFO[tool.type].footprint[1] * 2]} position={[hover.x, 0.1, hover.z]} color="#f97316" emissive="#f97316" emissiveIntensity={0.6} shadow={false} />
        </group>
      )}
      {drawRect && drawRect.w > 0 && drawRect.d > 0 && (
        <Box size={[drawRect.w, 0.1, drawRect.d]} position={[drawRect.x + drawRect.w / 2, 0.1, drawRect.z + drawRect.d / 2]} color="#f97316" emissive="#f97316" emissiveIntensity={0.35} shadow={false} />
      )}
    </group>
  );
}

function SelectionMarker({ item }: { item: Furniture }) {
  const [hx, hz] = FURNITURE_INFO[item.type].footprint;
  const [ex, ez] = item.rot % 2 === 0 ? [hx, hz] : [hz, hx];
  return <Box size={[ex * 2 + 0.2, 0.02, ez * 2 + 0.2]} position={[item.x, 0.095, item.z]} color="#f97316" emissive="#f97316" emissiveIntensity={0.8} shadow={false} />;
}

function area(f: Furniture) {
  const [hx, hz] = FURNITURE_INFO[f.type].footprint;
  return hx * hz;
}
