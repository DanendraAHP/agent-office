// Cached low-poly building blocks: every box of the same size and colour shares geometry and material.
import { forwardRef } from "react";
import * as THREE from "three";

const boxes = new Map<string, THREE.BoxGeometry>();
const cylinders = new Map<string, THREE.CylinderGeometry>();
const mats = new Map<string, THREE.MeshStandardMaterial>();

export function boxGeo(w: number, h: number, d: number) {
  const k = `${w}|${h}|${d}`;
  let g = boxes.get(k);
  if (!g) boxes.set(k, (g = new THREE.BoxGeometry(w, h, d)));
  return g;
}

export function cylGeo(rt: number, rb: number, h: number, seg = 12) {
  const k = `${rt}|${rb}|${h}|${seg}`;
  let g = cylinders.get(k);
  if (!g) cylinders.set(k, (g = new THREE.CylinderGeometry(rt, rb, h, seg)));
  return g;
}

export function mat(color: string, opts: { emissive?: string; roughness?: number; metalness?: number; emissiveIntensity?: number; opacity?: number; flat?: boolean } = {}) {
  const k = `${color}|${opts.emissive ?? ""}|${opts.roughness ?? 0.8}|${opts.metalness ?? 0}|${opts.emissiveIntensity ?? 1}|${opts.opacity ?? 1}|${opts.flat ? 1 : 0}`;
  let m = mats.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.8,
      metalness: opts.metalness ?? 0,
      flatShading: !!opts.flat,
      ...(opts.emissive ? { emissive: new THREE.Color(opts.emissive), emissiveIntensity: opts.emissiveIntensity ?? 1 } : {}),
      ...(opts.opacity !== undefined && opts.opacity < 1 ? { transparent: true, opacity: opts.opacity, depthWrite: false } : {}),
    });
    mats.set(k, m);
  }
  return m;
}

type Vec3 = [number, number, number];

interface BoxProps {
  size: Vec3;
  position?: Vec3;
  rotation?: Vec3;
  color: string;
  emissive?: string;
  emissiveIntensity?: number;
  shadow?: boolean;
  material?: THREE.Material;
}

/** A box whose `position` is its centre. */
export const Box = forwardRef<THREE.Mesh, BoxProps>(function Box({ size, position, rotation, color, emissive, emissiveIntensity, shadow = true, material }, ref) {
  return (
    <mesh
      ref={ref}
      geometry={boxGeo(...size)}
      material={material ?? mat(color, { emissive, emissiveIntensity })}
      position={position}
      rotation={rotation}
      castShadow={shadow}
      receiveShadow
    />
  );
});

export function Cyl({ r, rb, h, position, color, seg, emissive }: { r: number; rb?: number; h: number; position?: Vec3; color: string; seg?: number; emissive?: string }) {
  return <mesh geometry={cylGeo(r, rb ?? r, h, seg)} material={mat(color, { emissive })} position={position} castShadow receiveShadow />;
}
