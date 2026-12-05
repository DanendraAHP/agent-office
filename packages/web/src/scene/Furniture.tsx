// Procedural low-poly furniture. Local frame: +z is the "front"; desks seat their user on the -z side.
import type { Furniture, FurnitureType, ThemeId } from "@claude-office/shared";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { useAmbient, useTheme } from "./ambient.ts";
import { animateKit, resetKit } from "./kit.ts";
import { Box, Cyl } from "./parts.tsx";
import { buildFurniture } from "./themedFurniture.ts";

export const FURNITURE_INFO: Record<FurnitureType, { label: string; footprint: [number, number] }> = {
  desk: { label: "Desk (a seat)", footprint: [0.85, 0.75] },
  plant: { label: "Plant", footprint: [0.3, 0.3] },
  sofa: { label: "Sofa", footprint: [0.95, 0.45] },
  "meeting-table": { label: "Meeting table", footprint: [1.25, 0.65] },
  whiteboard: { label: "Whiteboard", footprint: [0.85, 0.2] },
  "coffee-machine": { label: "Coffee counter", footprint: [0.6, 0.32] },
  bookshelf: { label: "Bookshelf", footprint: [0.82, 0.22] },
  rug: { label: "Rug", footprint: [1.2, 0.8] },
  lamp: { label: "Floor lamp", footprint: [0.22, 0.22] },
  "server-rack": { label: "Server rack", footprint: [0.36, 0.46] },
  "water-cooler": { label: "Water cooler", footprint: [0.24, 0.24] },
  arcade: { label: "Arcade cabinet", footprint: [0.4, 0.4] },
};

const WOOD = "#8b6a4f";
const DARK = "#2b3240";
const METAL = "#6b7280";

function Desk() {
  return (
    <group>
      <Box size={[1.6, 0.06, 0.8]} position={[0, 0.72, 0]} color={WOOD} />
      {[-0.72, 0.72].map((x) => (
        <Box key={x} size={[0.06, 0.7, 0.7]} position={[x, 0.35, 0]} color={DARK} />
      ))}
      {/* Monitor faces the seat (-z). */}
      <Box size={[0.72, 0.42, 0.04]} position={[0, 1.04, 0.18]} color="#1f2937" />
      <Box size={[0.64, 0.34, 0.01]} position={[0, 1.04, 0.155]} color="#93c5fd" emissive="#60a5fa" emissiveIntensity={0.6} shadow={false} />
      <Box size={[0.08, 0.2, 0.06]} position={[0, 0.84, 0.2]} color="#1f2937" />
      <Box size={[0.5, 0.02, 0.16]} position={[0, 0.76, -0.14]} color="#d1d5db" />
      {/* Chair behind the person. */}
      <Box size={[0.5, 0.08, 0.5]} position={[0, 0.48, -1.1]} color="#374151" />
      <Box size={[0.5, 0.55, 0.08]} position={[0, 0.78, -1.34]} color="#374151" />
      <Cyl r={0.04} h={0.44} position={[0, 0.22, -1.1]} color={METAL} />
    </group>
  );
}

function Plant() {
  return (
    <group>
      <Cyl r={0.2} rb={0.15} h={0.36} position={[0, 0.18, 0]} color="#b45309" />
      <mesh position={[0, 0.62, 0]} castShadow>
        <icosahedronGeometry args={[0.3, 0]} />
        <meshStandardMaterial color="#22c55e" flatShading roughness={0.9} />
      </mesh>
      <mesh position={[0.12, 0.85, 0.05]} castShadow>
        <icosahedronGeometry args={[0.2, 0]} />
        <meshStandardMaterial color="#4ade80" flatShading roughness={0.9} />
      </mesh>
    </group>
  );
}

function Sofa({ color = "#475569" }: { color?: string }) {
  return (
    <group>
      <Box size={[1.8, 0.4, 0.8]} position={[0, 0.25, 0]} color={color} />
      <Box size={[1.8, 0.5, 0.2]} position={[0, 0.6, -0.3]} color={color} />
      {[-0.85, 0.85].map((x) => (
        <Box key={x} size={[0.16, 0.55, 0.8]} position={[x, 0.33, 0]} color={color} />
      ))}
    </group>
  );
}

function MeetingTable() {
  return (
    <group>
      <Box size={[2.4, 0.06, 1.2]} position={[0, 0.72, 0]} color={WOOD} />
      <Box size={[0.2, 0.7, 0.8]} position={[-0.9, 0.35, 0]} color={DARK} />
      <Box size={[0.2, 0.7, 0.8]} position={[0.9, 0.35, 0]} color={DARK} />
      {[-0.7, 0, 0.7].flatMap((x) => [
        <Box key={`${x}a`} size={[0.45, 0.45, 0.45]} position={[x, 0.23, 0.85]} color="#334155" />,
        <Box key={`${x}b`} size={[0.45, 0.45, 0.45]} position={[x, 0.23, -0.85]} color="#334155" />,
      ])}
    </group>
  );
}

function Whiteboard() {
  return (
    <group>
      <Box size={[1.6, 1.0, 0.05]} position={[0, 1.3, 0]} color="#f8fafc" emissive="#f1f5f9" emissiveIntensity={0.15} />
      <Box size={[0.5, 0.04, 0.01]} position={[-0.3, 1.5, 0.03]} color="#2563eb" shadow={false} />
      <Box size={[0.7, 0.04, 0.01]} position={[0.1, 1.35, 0.03]} color="#dc2626" shadow={false} />
      <Box size={[0.4, 0.04, 0.01]} position={[-0.2, 1.2, 0.03]} color="#16a34a" shadow={false} />
      {[-0.7, 0.7].map((x) => (
        <Box key={x} size={[0.05, 1.8, 0.05]} position={[x, 0.9, 0]} color={METAL} />
      ))}
    </group>
  );
}

function CoffeeCounter() {
  return (
    <group>
      <Box size={[1.2, 0.9, 0.6]} position={[0, 0.45, 0]} color="#e5e7eb" />
      <Box size={[0.4, 0.5, 0.35]} position={[-0.25, 1.15, 0]} color="#111827" />
      <Box size={[0.08, 0.06, 0.01]} position={[-0.25, 1.25, 0.18]} color="#ef4444" emissive="#ef4444" shadow={false} />
      <Cyl r={0.05} h={0.1} position={[0.2, 0.95, 0.05]} color="#f8fafc" />
      <Cyl r={0.05} h={0.1} position={[0.38, 0.95, -0.05]} color="#fde68a" />
    </group>
  );
}

const BOOK_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#a855f7", "#f97316", "#06b6d4"];
function Bookshelf() {
  return (
    <group>
      <Box size={[1.6, 2.0, 0.4]} position={[0, 1.0, 0]} color="#7c5a3c" />
      {[0.45, 0.95, 1.45].map((y, row) =>
        Array.from({ length: 7 }, (_, i) => (
          <Box
            key={`${row}-${i}`}
            size={[0.14, 0.32 + ((i + row) % 3) * 0.04, 0.3]}
            position={[-0.6 + i * 0.2, y + 0.17, 0.06]}
            color={BOOK_COLORS[(i + row * 2) % BOOK_COLORS.length]}
          />
        )),
      )}
    </group>
  );
}

function Rug({ color = "#7c2d12" }: { color?: string }) {
  return (
    <group>
      <Box size={[2.4, 0.02, 1.6]} position={[0, 0.01, 0]} color={color} shadow={false} />
      <Box size={[2.0, 0.022, 1.2]} position={[0, 0.012, 0]} color="#9a3412" shadow={false} />
    </group>
  );
}

function Lamp() {
  return (
    <group>
      <Cyl r={0.18} h={0.04} position={[0, 0.1, 0]} color={DARK} />
      <Cyl r={0.025} h={1.5} position={[0, 0.85, 0]} color={METAL} />
      <Cyl r={0.12} rb={0.22} h={0.25} position={[0, 1.65, 0]} color="#fef3c7" emissive="#fde68a" />
    </group>
  );
}

function ServerRack() {
  return (
    <group>
      <Box size={[0.7, 1.9, 0.9]} position={[0, 0.95, 0]} color="#111827" />
      {[0.4, 0.7, 1.0, 1.3, 1.6].map((y) => (
        <Box key={y} size={[0.5, 0.04, 0.01]} position={[0, y, 0.455]} color="#22c55e" emissive="#22c55e" shadow={false} />
      ))}
    </group>
  );
}

function WaterCooler() {
  return (
    <group>
      <Box size={[0.4, 0.9, 0.4]} position={[0, 0.45, 0]} color="#e5e7eb" />
      <Cyl r={0.17} h={0.45} position={[0, 1.13, 0]} color="#93c5fd" />
    </group>
  );
}

function Arcade() {
  return (
    <group>
      <Box size={[0.7, 1.8, 0.7]} position={[0, 0.9, 0]} color="#4c1d95" />
      <Box size={[0.55, 0.45, 0.02]} position={[0, 1.35, 0.36]} color="#22d3ee" emissive="#22d3ee" emissiveIntensity={0.8} shadow={false} />
      <Box size={[0.6, 0.06, 0.3]} position={[0, 0.98, 0.45]} color="#111827" />
    </group>
  );
}

export function FurnitureModel({ type, color }: { type: FurnitureType; color?: string }) {
  switch (type) {
    case "desk":
      return <Desk />;
    case "plant":
      return <Plant />;
    case "sofa":
      return <Sofa color={color} />;
    case "meeting-table":
      return <MeetingTable />;
    case "whiteboard":
      return <Whiteboard />;
    case "coffee-machine":
      return <CoffeeCounter />;
    case "bookshelf":
      return <Bookshelf />;
    case "rug":
      return <Rug color={color} />;
    case "lamp":
      return <Lamp />;
    case "server-rack":
      return <ServerRack />;
    case "water-cooler":
      return <WaterCooler />;
    case "arcade":
      return <Arcade />;
  }
}

/** `onActivate`: an in-world shortcut (a bookshelf opens Skills, a server rack MCP servers, the EM's desk the inbox). */
export function FurnitureItem({ item, onActivate }: { item: Furniture; onActivate?: () => void }) {
  const theme = useTheme();
  return (
    <group
      position={[item.x, 0.08, item.z]}
      rotation={[0, (-item.rot * Math.PI) / 2, 0]}
      onClick={onActivate ? (e) => (e.stopPropagation(), onActivate()) : undefined}
      onPointerOver={onActivate ? (e) => (e.stopPropagation(), (document.body.style.cursor = "pointer")) : undefined}
      onPointerOut={onActivate ? () => (document.body.style.cursor = "") : undefined}
    >
      {theme === "modern" ? <FurnitureModel type={item.type} color={item.color} /> : <ThemedFurniture theme={theme} type={item.type} x={item.x} color={item.color} />}
    </group>
  );
}

/** A themed piece (office-scene.js geometry); its flames flicker and its holograms spin with ambient effects on. */
function ThemedFurniture({ theme, type, x, color }: { theme: Exclude<ThemeId, "modern">; type: FurnitureType; x: number; color?: string }) {
  // Fantasy banners alternate by column, so only the rounded column matters.
  const column = type === "plant" && theme === "fantasy" ? Math.round(x) : 0;
  const piece = useMemo(() => buildFurniture(theme, type, column, color), [theme, type, column, color]);
  const ambient = useAmbient();
  const moves = piece.kit.flames.length + piece.kit.spinners.length > 0;
  useEffect(() => {
    if (!ambient) resetKit(piece.kit);
  }, [ambient, piece]);
  useFrame((state, dt) => {
    if (ambient && moves) animateKit(piece.kit, state.clock.elapsedTime, Math.min(dt, 0.1));
  });
  return <primitive object={piece.group} />;
}

/** Is point (px, pz) on this item's footprint? */
export function hitFurniture(item: Furniture, px: number, pz: number): boolean {
  const [hx, hz] = FURNITURE_INFO[item.type].footprint;
  const r = ((item.rot % 4) + 4) % 4;
  const [ex, ez] = r % 2 === 0 ? [hx, hz] : [hz, hx];
  // Desks extend backwards to cover the chair.
  let cz = item.z;
  if (item.type === "desk") {
    const shift = -0.35;
    if (r === 0) cz += shift;
    else if (r === 2) cz -= shift;
    else if (r === 1) return Math.abs(px - (item.x - shift)) <= ex && Math.abs(pz - item.z) <= ez;
    else return Math.abs(px - (item.x + shift)) <= ex && Math.abs(pz - item.z) <= ez;
  }
  return Math.abs(px - item.x) <= ex && Math.abs(pz - cz) <= ez;
}
