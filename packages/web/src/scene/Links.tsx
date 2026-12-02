// Animated dashed arcs between characters: delegation (parent → subagent) and "waiting for you" (agent → EM).
import { QuadraticBezierLine } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { positions } from "./positions.ts";

export interface Link {
  id: string;
  from: string;
  to: string;
  color: string;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpM = new THREE.Vector3();

function LinkLine({ link }: { link: Link }) {
  const ref = useRef<any>(null);
  useFrame((_, dt) => {
    const line = ref.current;
    if (!line) return;
    const a = positions.get(link.from);
    const b = positions.get(link.to);
    line.visible = !!(a && b);
    if (!a || !b) return;
    tmpA.set(a.x, 1.45, a.z);
    tmpB.set(b.x, 1.45, b.z);
    const lift = 1.45 + Math.min(4, a.distanceTo(b) * 0.25);
    tmpM.set((a.x + b.x) / 2, lift, (a.z + b.z) / 2);
    line.setPoints(tmpA, tmpB, tmpM);
    line.computeLineDistances?.();
    if (line.material) line.material.dashOffset -= dt * 1.2;
  });
  return (
    <QuadraticBezierLine
      ref={ref}
      start={[0, 0, 0]}
      end={[0, 0, 0.01]}
      color={link.color}
      lineWidth={2}
      dashed
      dashSize={0.35}
      gapSize={0.25}
      transparent
      opacity={0.9}
    />
  );
}

export function Links({ links }: { links: Link[] }) {
  return (
    <group>
      {links.map((l) => (
        <LinkLine key={l.id} link={l} />
      ))}
    </group>
  );
}
