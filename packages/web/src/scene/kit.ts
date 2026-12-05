// Imperative building blocks for the themed 3D pieces, shaped like the design's office-scene.js helpers
// (box, cyl, cone, ico) so its geometry ports line for line. Geometry and materials are cached and
// shared, so a group can be dropped without disposing anything.
import * as THREE from "three";
import { boxGeo, cylGeo, mat } from "./parts.tsx";

export type V3 = [number, number, number];

export interface Opts {
  emissive?: string;
  /** Emissive intensity. */
  ei?: number;
  opacity?: number;
  flat?: boolean;
  rot?: V3;
  seg?: number;
  shadow?: boolean;
  material?: THREE.Material;
}

/** A flame that flickers (and its light), or something that spins or bobs, when ambient effects are on. */
export interface Flame {
  fl: THREE.Object3D;
  pl: THREE.PointLight;
  base: number;
  ph: number;
}
export interface Spinner {
  o: THREE.Object3D;
  /** Radians per second. */
  s?: number;
  axis?: "y" | "z";
  /** Bob up and down around this height instead. */
  bob?: number;
}

const geos = new Map<string, THREE.BufferGeometry>();
export function cached<G extends THREE.BufferGeometry>(key: string, make: () => G): G {
  let g = geos.get(key) as G | undefined;
  if (!g) geos.set(key, (g = make()));
  return g;
}

const special = new Map<string, THREE.Material>();
/** A one-off material (glass, hologram), made once per key. */
export function specialMat<M extends THREE.Material>(key: string, make: () => M): M {
  let m = special.get(key) as M | undefined;
  if (!m) special.set(key, (m = make()));
  return m;
}

export const kmat = (color: string, o: Opts = {}) => mat(color, { emissive: o.emissive, emissiveIntensity: o.ei, opacity: o.opacity, flat: o.flat });

export class Kit {
  flames: Flame[] = [];
  spinners: Spinner[] = [];

  add<T extends THREE.Object3D>(g: THREE.Object3D, o: T, p: V3, rot?: V3): T {
    o.position.set(...p);
    if (rot) o.rotation.set(...rot);
    g.add(o);
    return o;
  }

  box(g: THREE.Object3D, s: V3, p: V3, c: string, o: Opts = {}): THREE.Mesh {
    const m = this.add(g, new THREE.Mesh(boxGeo(...s), o.material ?? kmat(c, o)), p, o.rot);
    m.castShadow = o.shadow !== false;
    m.receiveShadow = true;
    return m;
  }

  cyl(g: THREE.Object3D, r: number, rb: number, h: number, p: V3, c: string, o: Opts = {}): THREE.Mesh {
    const m = this.add(g, new THREE.Mesh(cylGeo(r, rb, h, o.seg ?? 12), o.material ?? kmat(c, o)), p, o.rot);
    m.castShadow = o.shadow !== false;
    m.receiveShadow = true;
    return m;
  }

  cone(g: THREE.Object3D, r: number, h: number, p: V3, c: string, o: Opts = {}): THREE.Mesh {
    const seg = o.seg ?? 8;
    const m = this.add(g, new THREE.Mesh(cached(`cone|${r}|${h}|${seg}`, () => new THREE.ConeGeometry(r, h, seg)), o.material ?? kmat(c, { ...o, flat: true })), p, o.rot);
    m.castShadow = o.shadow !== false;
    return m;
  }

  ico(g: THREE.Object3D, r: number, p: V3, c: string, o: Opts = {}, detail = 0): THREE.Mesh {
    const m = this.add(g, new THREE.Mesh(cached(`ico|${r}|${detail}`, () => new THREE.IcosahedronGeometry(r, detail)), o.material ?? kmat(c, { ...o, flat: true })), p, o.rot);
    m.castShadow = o.shadow !== false;
    return m;
  }

  torus(g: THREE.Object3D, r: number, tube: number, p: V3, c: string, o: Opts = {}, seg: [number, number] = [6, 24]): THREE.Mesh {
    const m = this.add(g, new THREE.Mesh(cached(`torus|${r}|${tube}|${seg}`, () => new THREE.TorusGeometry(r, tube, seg[0], seg[1])), o.material ?? kmat(c, o)), p, o.rot);
    m.castShadow = o.shadow !== false;
    return m;
  }

  /** A flat ring lying on the floor. */
  ring(g: THREE.Object3D, inner: number, outer: number, p: V3, c: string, o: Opts = {}): THREE.Mesh {
    return this.add(g, new THREE.Mesh(cached(`ring|${inner}|${outer}`, () => new THREE.RingGeometry(inner, outer, 40)), o.material ?? kmat(c, o)), p, [-Math.PI / 2, 0, 0]);
  }

  /** A see-through screen (holograms, glass boards). */
  screen(g: THREE.Object3D, w: number, h: number, p: V3, color: string, opacity: number): THREE.Mesh {
    const material = specialMat(`screen|${color}|${opacity}`, () => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
    return this.add(g, new THREE.Mesh(cached(`plane|${w}|${h}`, () => new THREE.PlaneGeometry(w, h)), material), p);
  }

  light(g: THREE.Object3D, color: string, intensity: number, distance: number, p: V3, flame?: THREE.Object3D): THREE.PointLight {
    const pl = this.add(g, new THREE.PointLight(color, intensity, distance, 2), p);
    if (flame) this.flames.push({ fl: flame, pl, base: intensity, ph: Math.random() * 9 });
    return pl;
  }
}

/** Move what flickers, spins or bobs. Call each frame while ambient effects are on. */
export function animateKit(k: { flames: Flame[]; spinners: Spinner[] }, t: number, dt: number) {
  for (const s of k.spinners) {
    if (s.bob !== undefined) s.o.position.y = s.bob + Math.sin(t * 2) * 0.08;
    else if (s.axis === "y") s.o.rotation.y += dt * (s.s ?? 0);
    else s.o.rotation.z += dt * (s.s ?? 0);
  }
  for (const f of k.flames) {
    const v = 0.85 + Math.sin(t * 13 + f.ph) * 0.1 + Math.sin(t * 7.3 + f.ph) * 0.08;
    f.pl.intensity = f.base * v;
    f.fl.scale.set(1, v, 1);
  }
}

/** Back to the still pose when ambient effects are switched off. */
export function resetKit(k: { flames: Flame[]; spinners: Spinner[] }) {
  for (const s of k.spinners) if (s.bob !== undefined) s.o.position.y = s.bob;
  for (const f of k.flames) {
    f.pl.intensity = f.base;
    f.fl.scale.set(1, 1, 1);
  }
}

/** Mix two colours (the design's Color.lerp(...).getStyle()). */
export function mix(a: string, b: string, t: number): string {
  return "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
}
