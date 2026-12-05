// A blocky low-poly office worker with a status ring. Its label lives in the overlay (Overlay.tsx).
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { AgentStatus, Spot } from "@claude-office/shared";
import { useReducedMotion } from "../motion.ts";
import { STATUS_COLOR, type Avatar } from "../view.ts";
import { blinkScale, REDUCED_WALK_MS, useTheme } from "./ambient.ts";
import { Box, boxGeo, mat } from "./parts.tsx";
import { hover, positions } from "./positions.ts";
import { SCENE_ENV, type RingStatus } from "./sceneEnv.ts";
import { buildLook, themedShirt, vikingHair } from "./themedLook.ts";

const SPEED = 2.6;
const FLOOR_Y = 0.08;

export interface CharacterProps {
  id: string;
  status: AgentStatus | "absent";
  avatar: Avatar;
  spot: Spot;
  /** Drawn translucent: a roster role that is not on the current task. */
  dim?: boolean;
  isEm?: boolean;
  /** Reviewers dress differently in the themed offices. */
  reviewer?: boolean;
  errorAt?: number;
  selected?: boolean;
  /** Start walking from this character's position (e.g. the agent that delegated). */
  spawnFrom?: string | null;
  onClick?: () => void;
}

export function Character(p: CharacterProps) {
  const root = useRef<THREE.Group>(null!);
  const body = useRef<THREE.Group>(null!);
  const head = useRef<THREE.Group>(null!);
  const armL = useRef<THREE.Group>(null!);
  const armR = useRef<THREE.Group>(null!);
  const legL = useRef<THREE.Group>(null!);
  const legR = useRef<THREE.Group>(null!);
  const ring = useRef<THREE.Mesh>(null!);
  const alert = useRef<THREE.Group>(null!);
  const torso = useRef<THREE.Mesh>(null!);
  const pos = useMemo(() => {
    const from = p.spawnFrom ? positions.get(p.spawnFrom) : undefined;
    return from ? from.clone() : new THREE.Vector3(p.spot.x, FLOOR_Y, p.spot.z);
    // Only the first position matters; later spots are walked to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const phase = useMemo(() => Math.random() * Math.PI * 2, []);

  useEffect(() => {
    positions.set(p.id, pos);
    return () => {
      if (positions.get(p.id) === pos) positions.delete(p.id);
      if (hover.key === p.id) hover.key = null;
    };
  }, [p.id, pos]);

  const theme = useTheme();
  const env = SCENE_ENV[theme];
  const reduced = useReducedMotion();
  // Under reduced motion a move is a 150 ms fade at the new spot, not a walk.
  const blink = useRef<number | null>(null);
  const opacity = p.dim ? 0.32 : 1;
  const m = (c: string) => mat(c, { opacity });
  const shirtColor = themedShirt(theme, p.avatar.shirt);
  const hairColor = theme === "vikings" ? vikingHair(p.avatar.hair) : p.avatar.hair;
  const shirt = m(shirtColor);
  const skin = m(p.avatar.skin);
  const hair = m(hairColor);
  const pants = m(env.pants);
  const errorMat = mat("#ef4444", { emissive: "#ef4444", emissiveIntensity: 0.8 });
  const ringColor = p.status === "done" ? STATUS_COLOR.done : env.status[p.status as RingStatus];
  const halo = theme === "futuristic";
  const acc = p.avatar.accessory;
  const look = useMemo(
    () => buildLook(theme, { accessory: acc, shirt: shirtColor, hair: hairColor, opacity, isEm: !!p.isEm, reviewer: !!p.reviewer }),
    [theme, acc, shirtColor, hairColor, opacity, p.isEm, p.reviewer],
  );

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime + phase;
    const target = new THREE.Vector3(p.spot.x, FLOOR_Y, p.spot.z);
    const delta = target.clone().sub(pos);
    const dist = delta.length();
    let moving = dist > 0.03;
    if (reduced) {
      const now = performance.now();
      if (moving && blink.current === null) blink.current = now;
      if (blink.current !== null) {
        const ms = now - blink.current;
        if (ms >= REDUCED_WALK_MS / 2) pos.copy(target);
        root.current.scale.setScalar(blinkScale(ms));
        if (ms >= REDUCED_WALK_MS) blink.current = null;
      }
      moving = false;
    } else if (moving) pos.add(delta.multiplyScalar(Math.min(1, (SPEED * dt) / dist)));
    root.current.position.copy(pos);

    // Face the walking direction, or the desk when seated.
    const want = moving ? Math.atan2(target.x - pos.x, target.z - pos.z) : p.spot.facing;
    let diff = want - root.current.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    root.current.rotation.y += diff * Math.min(1, dt * 8);

    let armX = 0;
    let armRX = 0;
    let legX = 0;
    let bodyY = 0;
    let headZ = 0;
    if (moving) {
      const s = Math.sin(t * 11);
      legX = s * 0.6;
      armX = -s * 0.5;
      armRX = s * 0.5;
      bodyY = Math.abs(Math.cos(t * 11)) * 0.05;
    } else if (p.status === "working") {
      armX = -1.15 + Math.sin(t * 17) * 0.12;
      armRX = -1.15 + Math.sin(t * 17 + 1.4) * 0.12;
    } else if (p.status === "reviewing") {
      armX = -0.25;
      armRX = -2.1;
      headZ = Math.sin(t * 1.4) * 0.12;
    } else if (p.status === "waiting") {
      bodyY = Math.abs(Math.sin(t * 3.5)) * 0.07;
      armRX = -2.6 + Math.sin(t * 7) * 0.2;
    } else {
      bodyY = Math.sin(t * 1.8) * 0.01;
    }
    armL.current.rotation.x = armX;
    armR.current.rotation.x = moving ? armRX : armRX || armX;
    legL.current.rotation.x = legX;
    legR.current.rotation.x = -legX;
    body.current.position.y = bodyY;
    head.current.rotation.z = headZ;

    const pulse = p.status === "waiting" ? 1 + Math.sin(t * 5) * 0.12 : 1;
    ring.current.scale.setScalar(pulse);
    alert.current.visible = p.status === "waiting" && !p.dim;
    alert.current.position.y = 2.05 + Math.sin(t * 5) * 0.05;
    const flashing = p.errorAt !== undefined && Date.now() - p.errorAt < 1500;
    torso.current.material = flashing ? errorMat : shirt;
  });

  return (
    <group
      ref={root}
      onClick={p.onClick ? (e) => (e.stopPropagation(), p.onClick!()) : undefined}
      onPointerOver={(e) => {
        e.stopPropagation();
        hover.key = p.id;
        if (p.onClick) document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        if (hover.key === p.id) hover.key = null;
        document.body.style.cursor = "";
      }}
    >
      {/* Invisible hit box: easy to click, and hovering it shows the label of a role that is not on this task. */}
      <mesh position={[0, 0.9, 0]} geometry={boxGeo(0.8, 1.9, 0.8)} visible={false} />
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        {halo ? <circleGeometry args={[p.selected ? 0.6 : 0.52, 32]} /> : <ringGeometry args={[0.36, p.selected ? 0.5 : 0.44, 32]} />}
        <meshBasicMaterial
          color={p.dim ? env.status.absent : ringColor}
          transparent
          opacity={p.dim ? 0.4 : halo ? 0.55 : 0.95}
          blending={halo ? THREE.AdditiveBlending : THREE.NormalBlending}
          depthWrite={!halo}
        />
      </mesh>
      <group ref={body}>
        <group ref={legL} position={[-0.11, 0.5, 0]}>
          <mesh geometry={boxGeo(0.15, 0.5, 0.17)} material={pants} position={[0, -0.25, 0]} castShadow />
        </group>
        <group ref={legR} position={[0.11, 0.5, 0]}>
          <mesh geometry={boxGeo(0.15, 0.5, 0.17)} material={pants} position={[0, -0.25, 0]} castShadow />
        </group>
        <mesh ref={torso} geometry={boxGeo(0.46, 0.52, 0.27)} material={shirt} position={[0, 0.76, 0]} castShadow />
        <group ref={armL} position={[-0.3, 0.98, 0]}>
          <mesh geometry={boxGeo(0.13, 0.48, 0.15)} material={shirt} position={[0, -0.22, 0]} castShadow />
          <mesh geometry={boxGeo(0.12, 0.1, 0.13)} material={skin} position={[0, -0.49, 0]} />
        </group>
        <group ref={armR} position={[0.3, 0.98, 0]}>
          <mesh geometry={boxGeo(0.13, 0.48, 0.15)} material={shirt} position={[0, -0.22, 0]} castShadow />
          <mesh geometry={boxGeo(0.12, 0.1, 0.13)} material={skin} position={[0, -0.49, 0]} />
        </group>
        <group ref={head} position={[0, 1.22, 0]}>
          <mesh geometry={boxGeo(0.36, 0.36, 0.34)} material={skin} castShadow />
          <mesh geometry={boxGeo(0.38, 0.1, 0.36)} material={hair} position={[0, 0.2, 0]} />
          <mesh geometry={boxGeo(0.38, 0.26, 0.08)} material={hair} position={[0, 0.06, -0.15]} />
          <mesh geometry={boxGeo(0.055, 0.07, 0.01)} material={m("#1f2937")} position={[-0.08, 0.02, 0.172]} />
          <mesh geometry={boxGeo(0.055, 0.07, 0.01)} material={m("#1f2937")} position={[0.08, 0.02, 0.172]} />
          {look ? <primitive object={look.head} /> : <Accessory kind={acc} opacity={opacity} />}
        </group>
        {look ? <primitive object={look.body} /> : acc === "tie" && <Box size={[0.07, 0.32, 0.02]} position={[0, 0.78, 0.14]} color="#7f1d1d" />}
      </group>
      <group ref={alert} visible={false}>
        <Box size={[0.09, 0.26, 0.09]} position={[0, 0.12, 0]} color={env.status.waiting} emissive={env.status.waiting} emissiveIntensity={0.7} shadow={false} />
        <Box size={[0.09, 0.09, 0.09]} position={[0, -0.1, 0]} color={env.status.waiting} emissive={env.status.waiting} emissiveIntensity={0.7} shadow={false} />
      </group>
    </group>
  );
}

function Accessory({ kind, opacity }: { kind: Avatar["accessory"]; opacity: number }) {
  const m = (c: string) => mat(c, { opacity });
  switch (kind) {
    case "glasses":
      return (
        <group position={[0, 0.03, 0.18]}>
          <mesh geometry={boxGeo(0.13, 0.09, 0.02)} material={m("#111827")} position={[-0.085, 0, 0]} />
          <mesh geometry={boxGeo(0.13, 0.09, 0.02)} material={m("#111827")} position={[0.085, 0, 0]} />
        </group>
      );
    case "headset":
      return (
        <group>
          <mesh geometry={boxGeo(0.42, 0.05, 0.06)} material={m("#111827")} position={[0, 0.24, 0]} />
          <mesh geometry={boxGeo(0.06, 0.14, 0.12)} material={m("#111827")} position={[-0.2, 0, 0]} />
          <mesh geometry={boxGeo(0.06, 0.14, 0.12)} material={m("#111827")} position={[0.2, 0, 0]} />
          <mesh geometry={boxGeo(0.03, 0.03, 0.16)} material={m("#111827")} position={[-0.17, -0.08, 0.1]} />
        </group>
      );
    case "cap":
      return (
        <group position={[0, 0.22, 0]}>
          <mesh geometry={boxGeo(0.4, 0.1, 0.38)} material={m("#1d4ed8")} />
          <mesh geometry={boxGeo(0.36, 0.03, 0.18)} material={m("#1d4ed8")} position={[0, -0.04, 0.26]} />
        </group>
      );
    case "beanie":
      return <mesh geometry={boxGeo(0.4, 0.16, 0.38)} material={m("#be185d")} position={[0, 0.24, 0]} />;
    case "crown":
      return (
        <group position={[0, 0.3, 0]}>
          <mesh geometry={boxGeo(0.34, 0.08, 0.34)} material={mat("#facc15", { emissive: "#ca8a04", emissiveIntensity: 0.4, opacity })} />
          {[-0.12, 0, 0.12].map((x) => (
            <mesh key={x} geometry={boxGeo(0.06, 0.1, 0.06)} material={mat("#facc15", { opacity })} position={[x, 0.08, 0.14]} />
          ))}
        </group>
      );
    default:
      return null;
  }
}
