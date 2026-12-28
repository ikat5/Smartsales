// The way from the SR to the next place (POST /field/sr/directions): which place, when to ask again, and how to write a distance.
import type { Key, Lang } from "./i18n";
import { digits } from "./order";
import { nextShop, startOf, type RouteMap } from "./routeMap";

export type Way = { key: string; km: number; minutes: number | null; kind: string; path: number[][] };
type Place = { lon: number; lat: number };

/** A shop the SR picked; else the place where work starts until work starts; else the next shop not visited. `key` is "start" or the shop's id. */
export function target(d: Pick<RouteMap, "market" | "shops" | "start">, working: boolean, chosen: number | null): (Place & { key: string; name: string }) | null {
  const m = startOf(d);
  const start = m?.lon == null || m.lat == null ? null : { key: "start", name: m.name, lon: m.lon, lat: m.lat };
  const s = d.shops.find((x) => x.id === chosen) ?? (working || !start ? nextShop(d.shops) : null);
  if (s) return { key: String(s.id), name: s.name, lon: s.lon, lat: s.lat };
  return working && d.shops.length ? null : start; // every shop is done: nowhere left to go
}

/** Metres between two near places (flat earth: exact enough to tell whether the SR moved). */
export const metres = (a: Place, b: Place) =>
  Math.hypot((a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180), a.lat - b.lat) * 111_195;

/** Ask at once for another place; else without a road way so far or 50 m off the road, and at most every 20 s, because the road server is
 *  shared. `off` is the distance from the road in metres; without it the distance from the last question counts. */
export function needWay(last: (Place & { key: string; at: number; road: boolean }) | null, now: Place & { key: string }, nowMs: number, off?: number | null): boolean {
  if (!last || last.key !== now.key) return true;
  return nowMs - last.at >= 20_000 && (!last.road || (off ?? metres(last, now)) >= 50);
}

/** The way to keep: an answer without roads never replaces a road way to the same place. */
export const betterWay = (old: Way | null, got: Way): Way => (got.kind !== "road" && old?.key === got.key && old.kind === "road" ? old : got);

/** The line to draw: real roads only, never a straight line across fields and rivers. */
export const roadLine = (w: Way | null): number[][] => (w?.kind === "road" ? w.path : []);

/** "850 m", "3.1 km", "240 km", in the digits of the language. */
export const distanceText = (km: number, t: (k: Key, v?: Record<string, string>) => string, lang: Lang) =>
  digits(km < 1 ? t("wayM", { m: String(Math.round(km * 1000)) }) : t("wayKm", { km: km < 10 ? km.toFixed(1) : String(Math.round(km)) }), lang);

/** True while the place is inside the map and not at its very edge. `box` is west, south, east, north. */
export function inView(p: Place, [w, s, e, n]: [number, number, number, number]): boolean {
  const x = (e - w) * 0.08, y = (n - s) * 0.08;
  return p.lon > w + x && p.lon < e - x && p.lat > s + y && p.lat < n - y;
}
