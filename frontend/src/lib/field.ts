// Field force (lane C1): form checks and map data. No React and no network, so Vitest can test them.

export type MarketForm = { name: string; lat: string; lon: string; radius: string; start: string; end: string };
export type MarketBody = { name: string; lat: number; lon: number; start_radius_m: number | null; work_start: string | null; work_end: string | null };
export type Checked<T> = { ok: true; body: T } | { ok: false; error: string };

export const EMPTY_MARKET: MarketForm = { name: "", lat: "", lon: "", radius: "", start: "09:00", end: "17:00" };

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** The same rules the server applies, so the user sees the mistake before sending. */
export function marketBody(f: MarketForm): Checked<MarketBody> {
  const name = f.name.trim();
  if (!name) return { ok: false, error: "Enter the market name." };
  const lat = num(f.lat), lon = num(f.lon);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { ok: false, error: "Latitude must be a number from -90 to 90 (click the map to fill it)." };
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) return { ok: false, error: "Longitude must be a number from -180 to 180 (click the map to fill it)." };
  const r = num(f.radius);
  if (f.radius.trim() !== "" && (!Number.isInteger(r) || r < 1 || r > 5000)) return { ok: false, error: "Start radius is a whole number of metres from 1 to 5000, or leave it empty for the company default." };
  if (f.start && f.end && f.start >= f.end) return { ok: false, error: "Working hours must end after they start." };
  return { ok: true, body: { name, lat, lon, start_radius_m: f.radius.trim() === "" ? null : r, work_start: f.start || null, work_end: f.end || null } };
}

/** The start point in the form, as map data; empty while the form has no valid point. */
export function startPoint(f: Pick<MarketForm, "lat" | "lon">): GeoJSON.FeatureCollection {
  const lat = num(f.lat), lon = num(f.lon);
  const ok = Math.abs(lat) <= 90 && Math.abs(lon) <= 180; // false for NaN too
  return { type: "FeatureCollection", features: ok ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lon, lat] } }] : [] };
}

export type RouteShop = { seq: number; shop_id: number; ext_id: string; name: string | null; owner_name: string | null; phone: string | null; lon: number; lat: number };
export type MarketDetail = {
  id: number; name: string; lat: number; lon: number; start_radius_m: number; fence_source: "auto" | "upload" | null;
  fence: GeoJSON.Polygon | null; routes: { id: number; name: string; shops: RouteShop[]; path?: number[][] }[];
};

/** Everything the route map draws: the fence, the start point, each route's shops in visit order and the road through them. */
export function routeGeoJson(m: MarketDetail): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (m.fence) features.push({ type: "Feature", properties: { kind: "fence" }, geometry: m.fence });
  features.push({ type: "Feature", properties: { kind: "start" }, geometry: { type: "Point", coordinates: [m.lon, m.lat] } });
  m.routes.forEach((r, ri) => {
    const shops = [...r.shops].sort((a, b) => a.seq - b.seq);
    for (const s of shops) features.push({ type: "Feature", properties: { kind: "shop", route: ri, seq: s.seq, label: String(s.seq) }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
    if ((r.path?.length ?? 0) > 1) features.push({ type: "Feature", properties: { kind: "route", route: ri }, geometry: { type: "LineString", coordinates: r.path! } });
  });
  return { type: "FeatureCollection", features };
}

/** Move the item at `i` one place up (-1) or down (+1); returns a new list and leaves the list alone at the ends. */
export function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** Read a fence file chosen by the user; the server checks the geometry, this only checks that it is JSON. */
export function parseGeoJsonText(text: string): Checked<unknown> {
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, error: "This file is not valid JSON. Upload a GeoJSON file with one polygon." };
  }
}

export const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");
