import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useReducedMotion } from "../motion.ts";
import * as THREE from "three";
import type { Furniture, Layout, ThemeId } from "@claude-office/shared";
import { useStore } from "../store.ts";
import { useAmbient, useTheme } from "./ambient.ts";
import { Kit } from "./kit.ts";
import { edgeSpots, SCENE_ENV } from "./sceneEnv.ts";
import { pine } from "./themedFurniture.ts";
import { Character } from "./Character.tsx";
import { Editor } from "./Editor.tsx";
import { FurnitureItem } from "./Furniture.tsx";
import { OverlayPass, SceneOverlay } from "./Overlay.tsx";
import { Box } from "./parts.tsx";
import { useSceneData, type SceneData } from "./people.ts";
import { RoomModel } from "./Room.tsx";

/** Ask the camera to re-fit or rotate (used by toolbar buttons). */
export const cameraCommand = (cmd: "fit" | "left" | "right") => window.dispatchEvent(new CustomEvent("office:camera", { detail: cmd }));

/** Centre and extra zoom for a close-up of one room (the Directory's live view). */
export interface CameraFocus {
  x: number;
  z: number;
  zoom: number;
}

function CameraRig({ layout, view, editing, focus }: { layout: Layout; view: "iso" | "top"; editing: boolean; focus?: CameraFocus }) {
  const camera = useThree((s) => s.camera) as THREE.OrthographicCamera;
  const size = useThree((s) => s.size);
  const controls = useRef<any>(null);
  // Once the EM pans, zooms or rotates, a resize (the inbox opening or folding) no longer re-fits the camera.
  const moved = useRef(false);

  const fit = () => {
    if (!size.width || !controls.current) return;
    moved.current = false;
    const cx = focus?.x ?? layout.width / 2;
    const cz = focus?.z ?? layout.depth / 2;
    const k = focus?.zoom ?? 1;
    const dist = 90;
    if (view === "top") {
      camera.position.set(cx, dist, cz + 0.01);
      camera.zoom = Math.min(size.width / (layout.width + 3), size.height / (layout.depth + 3)) * k;
    } else {
      const el = (35.264 * Math.PI) / 180;
      const az = Math.PI / 4;
      camera.position.set(cx + dist * Math.cos(el) * Math.sin(az), dist * Math.sin(el), cz + dist * Math.cos(el) * Math.cos(az));
      const span = layout.width + layout.depth;
      camera.zoom = Math.min(size.width / (span * 0.72 + 2), size.height / (span * 0.42 + 3)) * k;
    }
    camera.updateProjectionMatrix();
    controls.current.target.set(cx, 0, cz);
    controls.current.update();
  };

  // Fit when the layout or the view changes, and on resize unless the EM moved the camera.
  useEffect(fit, [layout.id, view, focus?.x, focus?.z, focus?.zoom]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!moved.current) fit();
  }, [size.width, size.height]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onCmd = (e: Event) => {
      const cmd = (e as CustomEvent).detail as string;
      if (cmd === "fit") return fit();
      const c = controls.current;
      if (!c || view === "top") return;
      moved.current = true;
      const offset = camera.position.clone().sub(c.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), (cmd === "left" ? 1 : -1) * (Math.PI / 2));
      camera.position.copy(c.target).add(offset);
      c.update();
    };
    window.addEventListener("office:camera", onCmd);
    return () => window.removeEventListener("office:camera", onCmd);
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      onStart={() => (moved.current = true)}
      enableDamping
      dampingFactor={0.12}
      enableRotate={!editing && view === "iso"}
      minPolarAngle={0.15}
      maxPolarAngle={1.25}
      minZoom={6}
      maxZoom={160}
      screenSpacePanning
      mouseButtons={{ LEFT: editing ? (-1 as THREE.MOUSE) : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
    />
  );
}

function Lights({ layout, theme }: { layout: Layout; theme: ThemeId }) {
  const env = SCENE_ENV[theme];
  const light = useRef<THREE.DirectionalLight>(null!);
  const scene = useThree((s) => s.scene);
  const cx = layout.width / 2;
  const cz = layout.depth / 2;
  const r = Math.max(layout.width, layout.depth) * 0.8 + 4;
  useEffect(() => {
    const l = light.current;
    scene.add(l.target);
    l.target.position.set(cx, 0, cz);
    l.shadow.camera.left = -r;
    l.shadow.camera.right = r;
    l.shadow.camera.top = r;
    l.shadow.camera.bottom = -r;
    l.shadow.camera.updateProjectionMatrix();
    return () => void scene.remove(l.target);
  }, [scene, cx, cz, r]);
  return (
    <>
      <hemisphereLight args={env.hemi} />
      <directionalLight ref={light} position={[cx - 12, 30, cz + 18]} color={env.sun[0]} intensity={env.sun[1]} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0005} />
    </>
  );
}

/** The ground around the office: a tight base (Modern), or open land with trees, or a grid. */
function Ground({ layout, theme }: { layout: Layout; theme: ThemeId }) {
  const env = SCENE_ENV[theme];
  const cx = layout.width / 2;
  const cz = layout.depth / 2;
  const trees = useMemo(() => {
    const g = new THREE.Group();
    if (!env.edge) return g;
    const k = new Kit();
    edgeSpots(layout).forEach(([x, z], i) => {
      const t = new THREE.Group();
      t.position.set(x, 0, z);
      t.scale.setScalar((env.edge === "pine" ? 1.6 : 1.5) + (i % 3) * 0.4);
      if (env.edge === "pine") pine(k, t);
      else if (env.edge === "oak") {
        k.cyl(t, 0.08, 0.1, 0.4, [0, 0.2, 0], "#4a3322", { seg: 6 });
        k.ico(t, 0.42, [0, 0.75, 0], i % 2 ? "#2f5d3a" : "#3d6e44");
      } else {
        k.cyl(t, 0.05, 0.06, 0.2, [0, 0.1, 0], "#5a3d26", { seg: 6 });
        k.cone(t, 0.18, 1.3, [0, 0.85, 0], "#3f5a34");
      }
      g.add(t);
    });
    return g;
  }, [env.edge, layout.width, layout.depth]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!env.wide) return <Box size={[layout.width + 6, 0.04, layout.depth + 6]} position={[cx, -0.03, cz]} color={env.ground} shadow={false} />;
  return (
    <group>
      <Box size={[layout.width + 40, 0.04, layout.depth + 40]} position={[cx, -0.05, cz]} color={env.ground} shadow={false} />
      {env.slab && <Box size={[layout.width + 1.2, 0.12, layout.depth + 1.2]} position={[cx, -0.02, cz]} color={env.slab} shadow={false} />}
      {env.grid && <gridHelper args={[80, 80, "#1b3a5c", "#0f2038"]} position={[cx, -0.02, cz]} />}
      <primitive object={trees} />
    </group>
  );
}

const SNOW = 700;

/** Falling snow over the office (Vikings, with ambient effects on). */
function Snow({ layout }: { layout: Layout }) {
  const points = useMemo(() => {
    const pos = new Float32Array(SNOW * 3);
    for (let i = 0; i < SNOW; i++) {
      pos[i * 3] = -12 + Math.random() * (layout.width + 24);
      pos[i * 3 + 1] = Math.random() * 16;
      pos[i * 3 + 2] = -12 + Math.random() * (layout.depth + 24);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color: "#f2f6fa", size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.75, depthWrite: false }));
  }, [layout.width, layout.depth]);
  useEffect(
    () => () => {
      points.geometry.dispose();
      (points.material as THREE.Material).dispose();
    },
    [points],
  );
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const t = state.clock.elapsedTime;
    const a = points.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      let y = a.getY(i) - dt * 1.1;
      if (y < 0) y = 16;
      a.setY(i, y);
      a.setX(i, a.getX(i) + Math.sin(t + i) * dt * 0.15);
    }
    a.needsUpdate = true;
  });
  return <primitive object={points} />;
}

/**
 * Shadows are redrawn a third of the frames (and at once when the office changes), not every frame:
 * the themed offices have many more pieces, and walking characters still look right at that rate.
 */
function ShadowPacer({ layout, theme }: { layout: Layout; theme: ThemeId }) {
  const gl = useThree((s) => s.gl);
  const frame = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => void (gl.shadowMap.autoUpdate = true);
  }, [gl]);
  useEffect(() => void (gl.shadowMap.needsUpdate = true), [gl, layout, theme]);
  useFrame(() => {
    if (++frame.current % 3 === 0) gl.shadowMap.needsUpdate = true;
  });
  return null;
}

/** In-world shortcuts (design 6a): the library's shelves open Skills, the server rack MCP servers, the EM's desk the inbox. */
function shortcutFor(f: Furniture, emDesk: string | undefined): (() => void) | undefined {
  const st = useStore.getState();
  if (f.type === "bookshelf") return () => st.set({ panel: "directory", directorySection: "skills" });
  if (f.type === "server-rack") return () => st.set({ panel: "directory", directorySection: "mcp" });
  if (f.id === emDesk) return () => useStore.getState().openInbox();
  return undefined;
}

function Scene({ data, focus }: { data: SceneData; focus?: CameraFocus }) {
  const { layout, people, links } = data;
  const editing = useStore((s) => s.editing);
  const view = useStore((s) => s.view);
  const selection = useStore((s) => s.selection);
  const theme = useTheme();
  const ambient = useAmbient();

  if (!layout) return null;
  const env = SCENE_ENV[theme];
  return (
    <>
      <color attach="background" args={[env.bg]} />
      <CameraRig layout={layout} view={view} editing={editing} focus={focus} />
      <Lights layout={layout} theme={theme} />
      <ShadowPacer layout={layout} theme={theme} />
      <Ground layout={layout} theme={theme} />
      {env.snow && ambient && <Snow layout={layout} />}
      {layout.rooms.map((r) => (
        <RoomModel key={r.id} room={r} editing={editing} selected={selection?.kind === "room" && selection.id === r.id} />
      ))}
      {layout.furniture.map((f) => (
        <FurnitureItem key={f.id} item={f} onActivate={editing ? undefined : shortcutFor(f, data.seating?.em?.deskId)} />
      ))}
      {editing && <Editor />}
      {people.map((p) => (
        <Character
          key={p.key}
          id={p.key}
          status={p.status}
          avatar={p.avatar}
          spot={p.spot}
          dim={p.dim}
          isEm={p.isEm}
          reviewer={p.reviewer}
          errorAt={p.errorAt}
          selected={p.selected}
          spawnFrom={p.spawnFrom}
          onClick={p.onClick}
        />
      ))}
      <OverlayPass people={people} links={links} />
    </>
  );
}

/** On a theme change the last frame of the old theme fades out over the new one (400 ms). */
function ThemeFade() {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const fade = useRef<HTMLCanvasElement>(null);
  const prev = useRef(theme);
  useLayoutEffect(() => {
    if (prev.current === theme) return;
    prev.current = theme;
    const el = fade.current;
    const gl = el?.parentElement?.querySelector<HTMLCanvasElement>("canvas:not(.theme-fade)");
    if (!el || !gl || reduced || !gl.width) return;
    el.width = gl.width;
    el.height = gl.height;
    el.getContext("2d")?.drawImage(gl, 0, 0);
    el.className = "theme-fade on";
    let raf = requestAnimationFrame(() => (raf = requestAnimationFrame(() => (el.className = "theme-fade out"))));
    return () => cancelAnimationFrame(raf);
  }, [theme, reduced]);
  return <canvas ref={fade} className="theme-fade" aria-hidden />;
}

export function OfficeCanvas({ focus }: { focus?: CameraFocus } = {}) {
  const set = useStore((s) => s.set);
  // Offline the scene freezes on the last known state (the CSS greys it out).
  const offline = useStore((s) => s.connection === "closed");
  const noFloors = useStore((s) => !!s.office && Object.keys(s.office.floors).length === 0);
  const data = useSceneData();
  const roster = data.people.filter((p) => p.dim).length;
  return (
    <>
      <Canvas
        frameloop={offline ? "demand" : "always"}
        shadows
        orthographic
        camera={{ position: [40, 40, 40], zoom: 30, near: 0.1, far: 1000 }}
        dpr={[1, 1.5]}
        // Keeps the last frame readable, for the theme cross-fade.
        gl={{ preserveDrawingBuffer: true }}
        onPointerMissed={() => set({ selectedAgent: null })}
      >
        <Scene data={data} focus={focus} />
      </Canvas>
      <ThemeFade />
      <SceneOverlay people={data.people} links={data.links} />
      {noFloors && roster > 0 && !focus && (
        <div className="scene-hint">
          {roster} agent{roster === 1 ? "" : "s"} on the roster · hover a desk to see who sits there
        </div>
      )}
    </>
  );
}
