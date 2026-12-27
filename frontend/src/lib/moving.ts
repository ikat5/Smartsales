// The moving marker of the salesman: which way it points, how it glides, and how much of the road is left.
import { metres } from "./wayTo";

type At = { lon: number; lat: number };
export type Fix = At & { accuracy: number; heading?: number | null; speed?: number | null };
export type Course = At & { deg: number | null };
const WALKING = 1, STEP_M = 10; // slower than 1 m/s the phone's direction is noise

/** Degrees from north, clockwise. */
export function bearing(a: At, b: At): number {
  const x = (b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), y = b.lat - a.lat;
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
}
/** The direction of travel. It changes only on a real move, so the arrow does not turn while the salesman stands. */
export function course(old: Course | null, f: Fix): Course {
  if ((f.speed ?? 0) >= WALKING && f.heading != null && !Number.isNaN(f.heading)) return { lon: f.lon, lat: f.lat, deg: f.heading };
  if (!old) return { lon: f.lon, lat: f.lat, deg: null };
  return metres(old, f) >= Math.max(STEP_M, f.accuracy) ? { lon: f.lon, lat: f.lat, deg: bearing(old, f) } : old;
}
/** Where the marker is drawn between two positions; `k` goes from 0 to 1. */
export const glide = (a: At, b: At, k: number): At => (k >= 1 ? { lon: b.lon, lat: b.lat } : { lon: a.lon + (b.lon - a.lon) * k, lat: a.lat + (b.lat - a.lat) * k });

export type Rest = { off: number; share: number; path: number[][] };
/** The part of the road that is still ahead: how far the salesman is off it (m), which share is left, and its line. Null without a road. */
export function rest(path: number[][], me: At): Rest | null {
  if (path.length < 2) return null;
  const fx = 111_195 * Math.cos((me.lat * Math.PI) / 180), fy = 111_195;
  const p = path.map(([x, y]) => [(x - me.lon) * fx, (y - me.lat) * fy]);
  const len = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]));
  let best = { off: Infinity, i: 0, k: 0 };
  len.forEach((l, i) => {
    const [ax, ay] = p[i], dx = p[i + 1][0] - ax, dy = p[i + 1][1] - ay;
    const k = l ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (l * l))) : 0;
    const off = Math.hypot(ax + dx * k, ay + dy * k);
    if (off < best.off) best = { off, i, k };
  });
  const { off, i, k } = best, [ax, ay] = path[i], [bx, by] = path[i + 1];
  const total = len.reduce((a, b) => a + b, 0), left = len.slice(i + 1).reduce((a, b) => a + b, len[i] * (1 - k));
  return { off, share: total ? left / total : 0, path: [[ax + (bx - ax) * k, ay + (by - ay) * k], ...path.slice(i + 1)] };
}
/** The walked way, cut where the phone gave no position for a while: a line across a gap would be invented. */
export function walked<T extends At>(path: T[], gapM = 300): number[][][] {
  const out: T[][] = [];
  path.forEach((p, i) => (i && metres(path[i - 1], p) <= gapM ? out[out.length - 1].push(p) : out.push([p])));
  return out.filter((x) => x.length > 1).map((x) => x.map((p) => [p.lon, p.lat]));
}
