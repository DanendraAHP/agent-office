import type { Room } from "@claude-office/shared";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { useStore } from "../store.ts";
import { Box } from "./parts.tsx";
import { roomDisplayName, SCENE_THEMES, type DecalStyle } from "./sceneTheme.ts";

const WALL_H = 0.5;
const WALL_T = 0.1;
const DOOR = 1.4;
const ACCENT = "#f97316";

export function RoomModel({ room, selected, editing }: { room: Room; selected: boolean; editing: boolean }) {
  const { x, z, w, d } = room;
  const wall = room.wallColor ?? "#3d4757";
  const wy = 0.08 + WALL_H / 2;
  const side = Math.max(0, (w - DOOR) / 2);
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
      <RoomDecal room={room} />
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

/** The room's name painted on its floor, near the front edge, so it turns with the office and never covers anyone. */
function RoomDecal({ room }: { room: Room }) {
  const theme = useStore((s) => s.settings?.theme ?? "modern");
  const themedNames = useStore((s) => s.settings?.themedNames ?? true);
  const style = SCENE_THEMES[theme].decal;
  const fontsReady = useFontLoaded(style.font);
  const text = roomDisplayName(room, theme, themedNames);
  const decal = useMemo(() => makeDecal(text, style, room.kind === "em-office", room.w), [text, style, room.kind, room.w, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      decal.texture.dispose();
      decal.geometry.dispose();
      decal.material.dispose();
    },
    [decal],
  );
  if (!text.trim()) return null;
  return (
    <mesh
      geometry={decal.geometry}
      material={decal.material}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[room.x + 0.4 + decal.width / 2, 0.095, room.z + room.d - 1.15]}
      renderOrder={2}
    />
  );
}

const DECAL_HEIGHT = 0.72;

function makeDecal(text: string, d: DecalStyle, em: boolean, roomW: number) {
  const t = d.upper ? text.toUpperCase() : text;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = d.font;
  const chars = [...t];
  const textW = chars.reduce((a, ch) => a + ctx.measureText(ch).width + d.track, 0);
  canvas.width = Math.max(1, Math.ceil(textW + 24));
  canvas.height = 92;
  ctx.font = d.font;
  ctx.fillStyle = em ? d.em : d.color;
  ctx.textBaseline = "middle";
  let px = 12;
  for (const ch of chars) {
    ctx.fillText(ch, px, 48);
    px += ctx.measureText(ch).width + d.track;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const aspect = canvas.width / canvas.height;
  const width = Math.max(0.4, Math.min(roomW - 0.8, aspect * DECAL_HEIGHT));
  const geometry = new THREE.PlaneGeometry(width, width / aspect);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  return { texture, geometry, material, width };
}

/** Bumps once the font is ready, so canvas text is drawn with it rather than the fallback. */
function useFontLoaded(font: string) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    document.fonts
      ?.load(font)
      .then(() => live && setN((x) => x + 1))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [font]);
  return n;
}
