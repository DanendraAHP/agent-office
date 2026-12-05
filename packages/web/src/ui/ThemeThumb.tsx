// A small isometric picture of the office in one theme, drawn from that theme's own colour variables
// (render it inside an element with data-theme). No bitmaps: a theme's thumbnail follows its tokens.
import type { ThemeId } from "@claude-office/shared";
import { useMemo } from "react";

const A = 7; // half a tile's width on screen
const B = 3.5; // half a tile's height
const CX = 90;
const TOP = 8;
const iso = (x: number, z: number): [number, number] => [CX + (x - z) * A, TOP + (x + z) * B];
const pts = (ps: Array<[number, number]>) => ps.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

const ROOMS = [
  ["ops", "be-room", "em-office"],
  ["fe-room", "data-room", "review-room"],
  ["library", "hot-desks", "pantry"],
];
const STATUS = ["--status-working", "--status-working", "--status-waiting", "--status-reviewing", "--status-working", "--status-idle"];

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function ThemeThumb({ theme }: { theme: ThemeId }) {
  const rooms = useMemo(() => ROOMS.flatMap((row, j) => row.map((id, i) => ({ id, x: i * 4, z: j * 4 }))), []);
  const snow = useMemo(() => {
    const r = rng(7);
    return Array.from({ length: 34 }, () => [r() * 180, r() * 96, 0.5 + r() * 0.9]);
  }, []);
  const wall = (x1: number, z1: number, x2: number, z2: number, h = 4) => {
    const [a, b] = [iso(x1, z1), iso(x2, z2)];
    return pts([a, b, [b[0], b[1] - h], [a[0], a[1] - h]]);
  };
  const desk = (x: number, z: number) => {
    const h = 1.6;
    const top = [iso(x, z), iso(x + 1, z), iso(x + 1, z + 0.5), iso(x, z + 0.5)].map(([sx, sy]) => [sx, sy - h] as [number, number]);
    const front = [iso(x, z + 0.5), iso(x + 1, z + 0.5)];
    return { top: pts(top), side: pts([front[0], front[1], [front[1][0], front[1][1] - h], [front[0][0], front[0][1] - h]]) };
  };

  return (
    <svg className="theme-thumb" viewBox="0 0 180 96" aria-hidden>
      <rect width="180" height="96" style={{ fill: "var(--scene-bg)" }} />
      <polygon points={pts([iso(-0.6, -0.6), iso(12.6, -0.6), iso(12.6, 12.6), iso(-0.6, 12.6)])} style={{ fill: "var(--ground)" }} />
      {theme === "futuristic" &&
        Array.from({ length: 14 }, (_, i) => (
          <g key={i} style={{ stroke: "var(--accent-2)", opacity: 0.28 }} strokeWidth={0.4}>
            <line x1={iso(i - 0.5, -0.5)[0]} y1={iso(i - 0.5, -0.5)[1]} x2={iso(i - 0.5, 12.5)[0]} y2={iso(i - 0.5, 12.5)[1]} />
            <line x1={iso(-0.5, i - 0.5)[0]} y1={iso(-0.5, i - 0.5)[1]} x2={iso(12.5, i - 0.5)[0]} y2={iso(12.5, i - 0.5)[1]} />
          </g>
        ))}
      {rooms.map((r) => (
        <g key={r.id}>
          <polygon points={pts([iso(r.x, r.z), iso(r.x + 4, r.z), iso(r.x + 4, r.z + 4), iso(r.x, r.z + 4)])} style={{ fill: `var(--room-${r.id}-floor)`, stroke: "var(--wall)" }} strokeWidth={0.8} />
          <polygon points={wall(r.x, r.z, r.x + 4, r.z)} style={{ fill: "var(--wall)" }} />
          <polygon points={wall(r.x, r.z, r.x, r.z + 4)} style={{ fill: "var(--wall)", filter: "brightness(0.8)" }} />
        </g>
      ))}
      {rooms.map((r, i) =>
        [0, 1].map((k) => {
          const d = desk(r.x + 0.6 + k * 1.9, r.z + 1);
          const [px, py] = iso(r.x + 1.1 + k * 1.9, r.z + 1.9);
          const status = STATUS[(i * 2 + k) % STATUS.length];
          const seated = (i + k) % 3 !== 2;
          return (
            <g key={`${r.id}-${k}`}>
              <polygon points={d.side} style={{ fill: "var(--3d-dark)" }} />
              <polygon points={d.top} style={{ fill: "var(--3d-wood)" }} />
              {seated && <circle cx={px} cy={py - 2.6} r={1.9} style={{ fill: `var(${status})` }} />}
              {seated && status === "--status-waiting" && <circle cx={px} cy={py - 2.6} r={3.2} fill="none" style={{ stroke: `var(${status})` }} strokeWidth={0.6} />}
            </g>
          );
        }),
      )}
      {theme === "fantasy" &&
        [iso(0.2, 4), iso(4, 0.2), iso(8, 0.2), iso(0.2, 8)].map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y - 6} r={4.5} fill="#f59e0b" opacity={0.25} />
            <circle cx={x} cy={y - 6} r={1.3} fill="#fbbf24" />
          </g>
        ))}
      {theme === "vikings" && snow.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#f8fafc" opacity={0.85} />)}
    </svg>
  );
}
