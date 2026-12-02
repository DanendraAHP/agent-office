// Labels and links over the 3D office. React renders the elements once per content change (SceneOverlay,
// outside the canvas); a pass inside the canvas (OverlayPass) projects, places and moves them every frame
// without re-rendering React.
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useStore } from "../store.ts";
import { Glyph } from "../ui/Glyph.tsx";
import { placeLabels, labelPriority, type LabelInput, type LabelMode } from "./labelLayout.ts";
import type { SceneLink, ScenePerson } from "./people.ts";
import { hover, positions } from "./positions.ts";
import { dashCycle, SCENE_THEMES, type LinkStyle } from "./sceneTheme.ts";

/** Labels sit this high above a character's feet. */
const LABEL_Y = 1.9;
const LINK_Y = 1.45;
const DASH_PERIOD_S = 2.4;

interface LabelEntry {
  el: HTMLDivElement;
  nm: HTMLSpanElement;
  act: HTMLSpanElement;
  measured: boolean;
  wFull: number;
  wName: number;
  wGlyph: number;
  h: number;
  mode: LabelMode | null;
}

const labels = new Map<string, LabelEntry>();
const linkEls = new Map<string, SVGPathElement>();

// Web fonts change label widths: measure again once they arrive.
if (typeof document !== "undefined" && document.fonts) {
  document.fonts.addEventListener("loadingdone", () => labels.forEach((l) => (l.measured = false)));
}

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The HTML layer over the canvas. */
export function SceneOverlay({ people, links }: { people: ScenePerson[]; links: SceneLink[] }) {
  const theme = useStore((s) => s.settings?.theme ?? "modern");
  const st = SCENE_THEMES[theme];
  return (
    <div className="scene-overlay" aria-hidden>
      <svg className="link-layer">
        {links.map((l) => (
          <LinkPath key={l.id} id={l.id} style={l.kind === "deleg" ? st.deleg : st.wait} />
        ))}
      </svg>
      {people.map((p) => (
        <SceneLabel key={p.key} p={p} theme={theme} />
      ))}
    </div>
  );
}

function LinkPath({ id, style }: { id: string; style: LinkStyle }) {
  const ref = useRef<SVGPathElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.dataset.cycle = String(dashCycle(style.dash));
    linkEls.set(id, el);
    return () => void (linkEls.get(id) === el && linkEls.delete(id));
  }, [id, style.dash]);
  return <path ref={ref} fill="none" stroke={style.color} strokeWidth={style.width} strokeDasharray={style.dash} strokeLinecap={style.cap ?? "butt"} opacity={0.9} />;
}

function SceneLabel({ p, theme }: { p: ScenePerson; theme: string }) {
  const el = useRef<HTMLDivElement>(null);
  const nm = useRef<HTMLSpanElement>(null);
  const act = useRef<HTMLSpanElement>(null);
  // Register on mount and re-measure whenever the content (or the theme's fonts) change.
  useLayoutEffect(() => {
    const entry: LabelEntry = { el: el.current!, nm: nm.current!, act: act.current!, measured: false, wFull: 0, wName: 0, wGlyph: 0, h: 0, mode: null };
    labels.set(p.key, entry);
    return () => void (labels.get(p.key) === entry && labels.delete(p.key));
  }, [p.key, p.name, p.activity, p.glyph, p.badge, p.dim, theme]);
  const waiting = p.glyph === "waiting" && !p.isEm;
  return (
    <div ref={el} className={`scene-label${p.isEm ? " em" : ""}${waiting ? " waiting" : ""}${p.selected ? " selected" : ""}${p.dim ? " dim" : ""}`}>
      {!p.isEm && <Glyph kind={p.glyph} />}
      <span ref={nm} className="nm">
        {p.name}
      </span>
      <span ref={act} className="act">
        {p.isEm ? "" : p.activity}
      </span>
      {p.isEm && p.badge > 0 && <span className="badge">{p.badge}</span>}
    </div>
  );
}

function measure(l: LabelEntry) {
  const { el, nm, act } = l;
  nm.style.display = "";
  act.style.display = act.textContent ? "" : "none";
  l.wFull = el.offsetWidth;
  act.style.display = "none";
  l.wName = el.offsetWidth;
  nm.style.display = "none";
  l.wGlyph = el.offsetWidth;
  l.h = el.offsetHeight;
  nm.style.display = "";
  l.measured = true;
  l.mode = null;
}

function applyMode(l: LabelEntry, mode: LabelMode, prio: number) {
  if (l.mode === mode) return;
  l.mode = mode;
  l.el.style.opacity = mode === "hidden" ? "0" : "1";
  l.nm.style.display = mode === "glyph" ? "none" : "";
  l.act.style.display = mode === "full" && l.act.textContent ? "" : "none";
  l.el.style.zIndex = String(20 - prio);
}

const v = new THREE.Vector3();
const A = new THREE.Vector3();
const B = new THREE.Vector3();
const M = new THREE.Vector3();
const P = new THREE.Vector3();

/** Runs inside the canvas: projects characters to the screen and moves labels and links. */
export function OverlayPass({ people, links }: { people: ScenePerson[]; links: SceneLink[] }) {
  const still = useMemo(reducedMotion, []);
  useFrame(({ camera, size, clock }) => {
    const project = (p: THREE.Vector3): [number, number] => {
      v.copy(p).project(camera);
      return [(v.x * 0.5 + 0.5) * size.width, (-v.y * 0.5 + 0.5) * size.height];
    };

    // Links: the same arcs as before (y 1.45, lifted by distance), drawn as SVG so themes can style them.
    const t = clock.elapsedTime;
    for (const l of links) {
      const path = linkEls.get(l.id);
      if (!path) continue;
      const a = positions.get(l.from);
      const b = positions.get(l.to);
      if (!a || !b) {
        path.style.display = "none";
        continue;
      }
      path.style.display = "";
      A.set(a.x, LINK_Y, a.z);
      B.set(b.x, LINK_Y, b.z);
      M.set((a.x + b.x) / 2, LINK_Y + Math.min(4, a.distanceTo(b) * 0.25), (a.z + b.z) / 2);
      let d = "";
      for (let s = 0; s <= 24; s++) {
        const u = s / 24;
        P.set(0, 0, 0)
          .addScaledVector(A, (1 - u) ** 2)
          .addScaledVector(M, 2 * u * (1 - u))
          .addScaledVector(B, u * u);
        const [x, y] = project(P);
        d += `${s ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      path.setAttribute("d", d);
      // Dashes travel along the link: from the delegating agent to its helper, from a waiting agent to you.
      const cycle = Number(path.dataset.cycle) || 48;
      path.style.strokeDashoffset = still ? "0" : String(-((t % DASH_PERIOD_S) / DASH_PERIOD_S) * cycle);
    }

    // Labels: place in priority order; colliding ones shrink.
    const inputs: LabelInput[] = [];
    const prio = new Map<string, number>();
    for (const p of people) {
      const l = labels.get(p.key);
      const pos = positions.get(p.key);
      if (!l || !pos) continue;
      if (!l.measured) measure(l);
      const [x, y] = project(P.set(pos.x, pos.y + LABEL_Y, pos.z));
      const input: LabelInput = { key: p.key, x, y, h: l.h, wFull: l.wFull, wName: l.wName, wGlyph: l.wGlyph, status: p.status, isEm: p.isEm, dim: p.dim, focus: p.selected || hover.key === p.key };
      inputs.push(input);
      prio.set(p.key, labelPriority(input));
      l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
    for (const [key, mode] of placeLabels(inputs)) applyMode(labels.get(key)!, mode, prio.get(key) ?? 9);
  });
  return null;
}
