/** Isometric 3D illustrations for the homepage, drawn as SVG boxes (no images, no 3D library). */

type BoxP = { x: number; y: number; z?: number; w: number; d: number; h: number; c: string; o?: number };

const P = (x: number, y: number, z: number) => `${((x - y) * 0.866).toFixed(1)},${((x + y) * 0.5 - z).toFixed(1)}`;

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function Box({ x, y, z = 0, w, d, h, c, o = 1 }: BoxP) {
  const t = z + h;
  return (
    <g opacity={o}>
      <polygon points={`${P(x, y + d, t)} ${P(x + w, y + d, t)} ${P(x + w, y + d, z)} ${P(x, y + d, z)}`} fill={shade(c, 0.86)} />
      <polygon points={`${P(x + w, y, t)} ${P(x + w, y + d, t)} ${P(x + w, y + d, z)} ${P(x + w, y, z)}`} fill={shade(c, 0.72)} />
      <polygon points={`${P(x, y, t)} ${P(x + w, y, t)} ${P(x + w, y + d, t)} ${P(x, y + d, t)}`} fill={c} />
    </g>
  );
}

// boxes drawn back to front, so nearer boxes cover farther ones
const sorted = (bs: BoxP[]) => [...bs].sort((a, b) => a.x + a.y + (a.z ?? 0) * 0.01 - (b.x + b.y + (b.z ?? 0) * 0.01));

const SCENES: Record<string, BoxP[]> = {
  upload: [
    ...[0, 1, 2, 3].map((i) => ({ x: 22, y: 26, z: 14 + i * 5, w: 40, d: 30, h: 4, c: i === 3 ? "#ffffff" : "#e2e8f0" })),
    { x: 70, y: 22, z: 14, w: 14, d: 14, h: 26, c: "#3b82f6" },
    { x: 70, y: 52, z: 14, w: 14, d: 14, h: 14, c: "#93c5fd" },
    { x: 30, y: 66, z: 14, w: 8, d: 8, h: 8, c: "#facc15" },
  ],
  forecast: [
    ...[10, 18, 27, 38, 50].map((h, i) => ({ x: 14 + i * 15, y: 40, z: 14, w: 10, d: 10, h, c: i === 4 ? "#4f46e5" : ["#bfdbfe", "#93c5fd", "#60a5fa", "#3b82f6"][i] })),
    { x: 18, y: 66, z: 14, w: 22, d: 16, h: 6, c: "#ffffff" },
    { x: 62, y: 70, z: 14, w: 10, d: 10, h: 10, c: "#facc15" },
  ],
  hotspots: [
    ...Array.from({ length: 16 }, (_, k) => {
      const i = k % 4, j = Math.floor(k / 4);
      const heat = [3, 6, 4, 2, 7, 18, 10, 4, 5, 14, 26, 8, 2, 6, 9, 3][k];
      return { x: 14 + i * 19, y: 14 + j * 19, z: 14, w: 16, d: 16, h: heat, c: heat > 20 ? "#e11d48" : heat > 12 ? "#f97316" : heat > 6 ? "#fbbf24" : "#fde68a" };
    }),
  ],
  distribution: [
    { x: 14, y: 16, z: 14, w: 44, d: 34, h: 24, c: "#e0e7ff" },
    { x: 14, y: 16, z: 38, w: 44, d: 34, h: 4, c: "#4f46e5" },
    { x: 66, y: 20, z: 14, w: 12, d: 12, h: 10, c: "#d6a36b" },
    { x: 66, y: 34, z: 14, w: 12, d: 12, h: 10, c: "#c98f52" },
    { x: 66, y: 27, z: 24, w: 12, d: 12, h: 10, c: "#e0b47f" },
    { x: 26, y: 64, z: 14, w: 34, d: 16, h: 14, c: "#2563eb" },
    { x: 60, y: 64, z: 14, w: 12, d: 16, h: 10, c: "#ffffff" },
  ],
  routes: [
    ...[[14, 70], [30, 70], [46, 70], [46, 54], [46, 38], [62, 38], [78, 38], [78, 22]].map(([x, y]) => ({ x, y, z: 14, w: 16, d: 16, h: 1.5, c: "#cbd5e1" })),
    { x: 18, y: 74, z: 15.5, w: 6, d: 6, h: 20, c: "#111827" },
    { x: 50, y: 42, z: 15.5, w: 6, d: 6, h: 16, c: "#f59e0b" },
    { x: 82, y: 26, z: 15.5, w: 6, d: 6, h: 22, c: "#e11d48" },
    { x: 14, y: 18, z: 14, w: 20, d: 20, h: 12, c: "#a7f3d0" },
    { x: 64, y: 66, z: 14, w: 18, d: 18, h: 9, c: "#bbf7d0" },
  ],
};
export type SceneName = keyof typeof SCENES;

/** One stage of the journey: a glossy slab with its scene on top. `hot` gives it the blue glowing edge. */
export function IsoScene({ scene, hot = false, className = "" }: { scene: SceneName; hot?: boolean; className?: string }) {
  const slab: BoxP = { x: 0, y: 0, w: 100, d: 100, h: 14, c: hot ? "#eef2ff" : "#f8fafc" };
  return (
    <svg viewBox="-95 -20 190 145" className={className} aria-hidden>
      <defs>
        <radialGradient id={`sh-${scene}`}><stop offset="0" stopColor="#6366f1" stopOpacity="0.28" /><stop offset="1" stopColor="#6366f1" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="0" cy="112" rx="92" ry="20" fill={`url(#sh-${scene})`} />
      {hot && <polygon className="glow-ring" points={`${P(-3, -3, 0)} ${P(103, -3, 0)} ${P(103, 103, 0)} ${P(-3, 103, 0)}`} fill="none" stroke="#3b82f6" strokeWidth="3" />}
      <Box {...slab} />
      {sorted(SCENES[scene]).map((b, i) => <Box key={i} {...b} />)}
    </svg>
  );
}

/** A single floating cube for backgrounds. */
export function IsoCube({ c = "#6366f1", className = "" }: { c?: string; className?: string }) {
  return (
    <svg viewBox="-30 -30 60 60" className={className} aria-hidden>
      <Box x={-10} y={-10} z={-12} w={22} d={22} h={22} c={c} />
    </svg>
  );
}
