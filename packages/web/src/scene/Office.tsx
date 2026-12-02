import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { computeSeating, type Layout } from "@claude-office/shared";
import { useLayout, useStore } from "../store.ts";
import { agentNames, avatarFor, visibleAgents } from "../view.ts";
import { Character } from "./Character.tsx";
import { Editor } from "./Editor.tsx";
import { FurnitureItem } from "./Furniture.tsx";
import { Links, type Link } from "./Links.tsx";
import { Box } from "./parts.tsx";
import { RoomModel } from "./Room.tsx";

const EM_AVATAR = { shirt: "#fb923c", skin: "#e8b48a", hair: "#1f2937", accessory: "crown" as const };

/** Ask the camera to re-fit or rotate (used by toolbar buttons). */
export const cameraCommand = (cmd: "fit" | "left" | "right") => window.dispatchEvent(new CustomEvent("office:camera", { detail: cmd }));

function CameraRig({ layout, view, editing }: { layout: Layout; view: "iso" | "top"; editing: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.OrthographicCamera;
  const size = useThree((s) => s.size);
  const controls = useRef<any>(null);
  // Once the EM pans, zooms or rotates, a resize (the inbox opening or folding) no longer re-fits the camera.
  const moved = useRef(false);

  const fit = () => {
    if (!size.width || !controls.current) return;
    moved.current = false;
    const cx = layout.width / 2;
    const cz = layout.depth / 2;
    const dist = 90;
    if (view === "top") {
      camera.position.set(cx, dist, cz + 0.01);
      camera.zoom = Math.min(size.width / (layout.width + 3), size.height / (layout.depth + 3));
    } else {
      const el = (35.264 * Math.PI) / 180;
      const az = Math.PI / 4;
      camera.position.set(cx + dist * Math.cos(el) * Math.sin(az), dist * Math.sin(el), cz + dist * Math.cos(el) * Math.cos(az));
      const span = layout.width + layout.depth;
      camera.zoom = Math.min(size.width / (span * 0.72 + 2), size.height / (span * 0.42 + 3));
    }
    camera.updateProjectionMatrix();
    controls.current.target.set(cx, 0, cz);
    controls.current.update();
  };

  // Fit when the layout or the view changes, and on resize unless the EM moved the camera.
  useEffect(fit, [layout.id, view]); // eslint-disable-line react-hooks/exhaustive-deps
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

function Scene() {
  const layout = useLayout();
  const editing = useStore((s) => s.editing);
  const view = useStore((s) => s.view);
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const selection = useStore((s) => s.selection);
  const selectedAgent = useStore((s) => s.selectedAgent);
  const emAway = useStore((s) => s.settings?.emAway ?? false);
  const set = useStore((s) => s.set);

  const resolved = roster?.resolved ?? {};
  const agents = useMemo(() => visibleAgents(office, floorId, now), [office, floorId, now]);
  const names = useMemo(() => agentNames(agents, resolved), [agents, resolved]);
  const seating = useMemo(() => (layout ? computeSeating({ layout, roster: resolved, agents }) : null), [layout, resolved, agents]);
  const floorInbox = office?.inbox.filter((i) => i.sessionId === floorId) ?? [];

  const links = useMemo<Link[]>(() => {
    const out: Link[] = [];
    const keys = new Set(agents.map((a) => a.key));
    for (const a of agents) {
      if (a.status !== "done" && a.parentKey && keys.has(a.parentKey)) out.push({ id: `d:${a.key}`, from: a.parentKey, to: a.key, color: "#60a5fa" });
    }
    for (const item of floorInbox) if (keys.has(item.agentKey)) out.push({ id: `w:${item.id}`, from: item.agentKey, to: "em", color: "#fb923c" });
    return out;
  }, [agents, floorInbox]);

  if (!layout) return null;
  return (
    <>
      <color attach="background" args={["#141920"]} />
      <CameraRig layout={layout} view={view} editing={editing} />
      <Lights layout={layout} />
      <Box size={[layout.width + 6, 0.04, layout.depth + 6]} position={[layout.width / 2, -0.03, layout.depth / 2]} color="#10151b" shadow={false} />
      {layout.rooms.map((r) => (
        <RoomModel key={r.id} room={r} editing={editing} selected={selection?.kind === "room" && selection.id === r.id} />
      ))}
      {layout.furniture.map((f) => (
        <FurnitureItem key={f.id} item={f} />
      ))}
      {editing && <Editor />}
      {!editing && seating && (
        <>
          {seating.em && (
            <Character
              id="em"
              name="You"
              isEm
              avatar={EM_AVATAR}
              spot={seating.em}
              status={floorInbox.length ? "waiting" : emAway ? "idle" : "working"}
              badge={floorInbox.length}
              bubble={floorInbox.length ? `${floorInbox.length} item${floorInbox.length > 1 ? "s" : ""} from this floor` : emAway ? "away" : undefined}
              onClick={() => useStore.getState().openInbox()}
            />
          )}
          {seating.idle.map(({ role, spot }) => (
            <Character key={`idle:${role}`} id={`idle:${role}`} name={resolved[role]?.displayName ?? role} status="absent" dim avatar={avatarFor(role, resolved)} spot={spot} />
          ))}
          {agents.map((a) => {
            const spot = seating.agents[a.key];
            if (!spot) return null;
            return (
              <Character
                key={a.key}
                id={a.key}
                name={names[a.key]}
                bubble={a.bubble}
                status={a.status}
                avatar={avatarFor(a.role, resolved)}
                spot={spot}
                errorAt={a.errorAt}
                selected={selectedAgent === a.key}
                spawnFrom={a.parentKey}
                onClick={() => set({ selectedAgent: a.key })}
              />
            );
          })}
          <Links links={links} />
        </>
      )}
    </>
  );
}

export function OfficeCanvas() {
  const set = useStore((s) => s.set);
  // Offline the scene freezes on the last known state (the CSS greys it out).
  const offline = useStore((s) => s.connection === "closed");
  return (
    <Canvas
      frameloop={offline ? "demand" : "always"}
      shadows
      orthographic
      camera={{ position: [40, 40, 40], zoom: 30, near: 0.1, far: 1000 }}
      dpr={[1, 2]}
      onPointerMissed={() => set({ selectedAgent: null })}
    >
      <Scene />
    </Canvas>
  );
}
