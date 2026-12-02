import { Html } from "@react-three/drei";
import type { Room } from "@claude-office/shared";
import { Box } from "./parts.tsx";

const WALL_H = 0.5;
const WALL_T = 0.1;
const DOOR = 1.4;
const ACCENT = "#f97316";

export function RoomModel({ room, selected, editing }: { room: Room; selected: boolean; editing: boolean }) {
  const { x, z, w, d } = room;
  const wall = room.wallColor ?? "#3d4757";
  const wy = 0.08 + WALL_H / 2;
  const side = Math.max(0, (w - DOOR) / 2);
  const labelColor = room.kind === "em-office" ? "#fdba74" : room.kind === "pantry" ? "#d6c7a1" : "#9fb0c3";
  return (
    <group>
      <Box size={[w - 0.04, 0.08, d - 0.04]} position={[x + w / 2, 0.04, z + d / 2]} color={room.floorColor} shadow={false} />
      <Box size={[w, WALL_H, WALL_T]} position={[x + w / 2, wy, z + WALL_T / 2]} color={wall} />
      <Box size={[WALL_T, WALL_H, d]} position={[x + WALL_T / 2, wy, z + d / 2]} color={wall} />
      <Box size={[WALL_T, WALL_H, d]} position={[x + w - WALL_T / 2, wy, z + d / 2]} color={wall} />
      {side > 0.05 && (
        <>
          <Box size={[side, WALL_H, WALL_T]} position={[x + side / 2, wy, z + d - WALL_T / 2]} color={wall} />
          <Box size={[side, WALL_H, WALL_T]} position={[x + w - side / 2, wy, z + d - WALL_T / 2]} color={wall} />
        </>
      )}
      <Html position={[x + 0.35, 0.62, z + 0.12]} zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
        <div className="room-label" style={{ color: labelColor }}>
          {room.name}
          {room.subtitle && <div className="room-sub">{room.subtitle}</div>}
        </div>
      </Html>
      {editing && selected && (
        <group>
          <Box size={[w, 0.03, 0.06]} position={[x + w / 2, 0.11, z]} color={ACCENT} emissive={ACCENT} shadow={false} />
          <Box size={[w, 0.03, 0.06]} position={[x + w / 2, 0.11, z + d]} color={ACCENT} emissive={ACCENT} shadow={false} />
          <Box size={[0.06, 0.03, d]} position={[x, 0.11, z + d / 2]} color={ACCENT} emissive={ACCENT} shadow={false} />
          <Box size={[0.06, 0.03, d]} position={[x + w, 0.11, z + d / 2]} color={ACCENT} emissive={ACCENT} shadow={false} />
          {roomCorners(room).map(([cx, cz]) => (
            <Box key={`${cx}-${cz}`} size={[0.4, 0.22, 0.4]} position={[cx, 0.2, cz]} color="#fff7ed" emissive={ACCENT} emissiveIntensity={0.5} />
          ))}
        </group>
      )}
    </group>
  );
}

export function roomCorners(r: Room): Array<[number, number]> {
  return [
    [r.x, r.z],
    [r.x + r.w, r.z],
    [r.x, r.z + r.d],
    [r.x + r.w, r.z + r.d],
  ];
}
