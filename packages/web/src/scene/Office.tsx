import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { Layout } from "@claude-office/shared";
import { useStore } from "../store.ts";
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

function Lights({ layout }: { layout: Layout }) {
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
      <hemisphereLight args={["#dbeafe", "#1e293b", 1.6]} />
      <directionalLight ref={light} position={[cx - 12, 30, cz + 18]} intensity={2.4} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0005} />
    </>
  );
}

function Scene({ data, focus }: { data: SceneData; focus?: CameraFocus }) {
  const { layout, people, links } = data;
  const editing = useStore((s) => s.editing);
  const view = useStore((s) => s.view);
  const selection = useStore((s) => s.selection);

  if (!layout) return null;
  return (
    <>
      <color attach="background" args={["#141920"]} />
      <CameraRig layout={layout} view={view} editing={editing} focus={focus} />
      <Lights layout={layout} />
      <Box size={[layout.width + 6, 0.04, layout.depth + 6]} position={[layout.width / 2, -0.03, layout.depth / 2]} color="#10151b" shadow={false} />
      {layout.rooms.map((r) => (
        <RoomModel key={r.id} room={r} editing={editing} selected={selection?.kind === "room" && selection.id === r.id} />
      ))}
      {layout.furniture.map((f) => (
        <FurnitureItem key={f.id} item={f} />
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
        onPointerMissed={() => set({ selectedAgent: null })}
      >
        <Scene data={data} focus={focus} />
      </Canvas>
      <SceneOverlay people={data.people} links={data.links} />
      {noFloors && roster > 0 && !focus && (
        <div className="scene-hint">
          {roster} agent{roster === 1 ? "" : "s"} on the roster · hover a desk to see who sits there
        </div>
      )}
    </>
  );
}
