import type { Room } from "@claude-office/shared";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { useStore } from "../store.ts";
import { useTheme } from "./ambient.ts";
import { specialMat } from "./kit.ts";
import { Box } from "./parts.tsx";
import { roomFloor, roomWall, SCENE_ENV } from "./sceneEnv.ts";
import { roomDisplayName, SCENE_THEMES, type DecalStyle } from "./sceneTheme.ts";
import { buildRoomDecor, DOOR } from "./themedRoom.ts";

const ACCENT = "#f97316";
const glassWall = () => specialMat("glass-wall", () => new THREE.MeshStandardMaterial({ color: "#7fd8ff", transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.2, depthWrite: false }));

export function RoomModel({ room, selected, editing }: { room: Room; selected: boolean; editing: boolean }) {
  const theme = useTheme();
  const env = SCENE_ENV[theme];
  const { x, z, w, d } = room;
  const H = env.wallH;
  const T = env.wallT;
  const floor = roomFloor(room, theme);
  const wall = roomWall(room, theme);
  // Glass walls in Futuristic, unless the EM gave this room its own wall colour.
  const glass = env.glass && wall === env.wall ? glassWall() : undefined;
  const shadow = !glass;
  const wy = 0.08 + H / 2;
  const side = Math.max(0, (w - DOOR) / 2);
  const decor = useMemo(() => buildRoomDecor(theme, room, floor), [theme, room.id, room.kind, x, z, w, d, floor]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group>
      <Box size={[w - 0.04, 0.08, d - 0.04]} position={[x + w / 2, 0.04, z + d / 2]} color={floor} shadow={false} />
      <Box size={[w, H, T]} position={[x + w / 2, wy, z + T / 2]} color={wall} material={glass} shadow={shadow} />
      <Box size={[T, H, d]} position={[x + T / 2, wy, z + d / 2]} color={wall} material={glass} shadow={shadow} />
      <Box size={[T, H, d]} position={[x + w - T / 2, wy, z + d / 2]} color={wall} material={glass} shadow={shadow} />
      {side > 0.05 && (
        <>
          <Box size={[side, H, T]} position={[x + side / 2, wy, z + d - T / 2]} color={wall} material={glass} shadow={shadow} />
          <Box size={[side, H, T]} position={[x + w - side / 2, wy, z + d - T / 2]} color={wall} material={glass} shadow={shadow} />
        </>
      )}
      <primitive object={decor} />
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
