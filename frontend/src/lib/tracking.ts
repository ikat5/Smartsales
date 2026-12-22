// Location pings (SR page) and the live map (management): the rules, kept apart from React so they can be tested.
import type { Status } from "./status";
export const DEFAULT_INTERVAL_S = 60;

export type PingReply = { interval_s: number; stored: boolean; reason: string | null };

/** The server owns the interval (config/erp.yaml ping_interval_s); a missing or silly value keeps the current one. */
export function intervalFrom(reply: unknown, current = DEFAULT_INTERVAL_S): number {
  const s = (reply as { interval_s?: unknown } | null)?.interval_s;
  return typeof s === "number" && Number.isFinite(s) && s > 0 ? s : current;
}

/** Milliseconds to wait before the next ping: none yet or overdue means now. */
export function msUntilNextPing(lastAt: number | null, now: number, intervalS: number): number {
  return lastAt == null ? 0 : Math.max(0, lastAt + intervalS * 1000 - now);
}

export type PingState = { sentAt: number | null; stored: boolean; failed: boolean };

/** Which sentence the SR sees under the check-in card. */
/** The word on the SR's ping chip and its status: the state is in the word, never in a pulsing dot. */
export function pingNote(s: PingState): { key: "pingWaiting" | "pingOn" | "pingOutside" | "pingFail"; status: Status } {
  if (s.failed) return { key: "pingFail", status: "problem" };
  if (s.sentAt == null) return { key: "pingWaiting", status: "watch" };
  return s.stored ? { key: "pingOn", status: "good" } : { key: "pingOutside", status: "watch" };
}

export type LiveSr = {
  salesman_id: number; name: string | null; phone: string | null; market: string | null; assigned: boolean;
  checked_in: boolean; outside_fence: boolean; ended_at?: string | null; last_ping_at: string | null; lon: number | null; lat: number | null; accuracy: number | null; source_tag: string | null;
};

/** "never today", "just now", "5 min ago", "2 h ago". */
export function agoLabel(iso: string | null, nowMs: number): string {
  if (!iso) return "no location today";
  const min = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60_000));
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
}

/** SRs that have a position, as map points; `sel` marks the selected one. */
export function srPoints(srs: LiveSr[], sel: number | null): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: srs.flatMap((s) =>
      s.lon == null || s.lat == null ? [] : [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [s.lon, s.lat] },
        properties: { name: s.name ?? `#${s.salesman_id}`, sel: s.salesman_id === sel ? 1 : 0, out: s.outside_fence ? 1 : 0 } }]),
  };
}

/** The day's path as one line (needs two points) plus its points. */
export function pathLine(path: { lon: number; lat: number }[]): GeoJSON.FeatureCollection {
  const c = path.map((p) => [p.lon, p.lat]);
  return { type: "FeatureCollection", features: c.length < 2 ? [] : [{ type: "Feature", geometry: { type: "LineString", coordinates: c }, properties: {} }] };
}

/** HH:MM in Bangladesh time, whatever the viewer's zone. */
export const hhmm = (iso: string | number) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });

export type SrDay = {
  fence: GeoJSON.Geometry | null; visit_path?: number[][]; areas: { name: string; planned: number; visited: number }[];
  day: string; sr: { id: number; name: string | null; phone: string | null }; market: string | null;
  path: { ts: string; lon: number; lat: number; accuracy: number | null; source_tag: string }[];
  visits: { shop_id: number; name: string | null; ts: string; lon: number | null; lat: number | null; outside: boolean }[];
  adherence: null | { share: number | null; in_order: boolean; planned: number; visited: number; outside: number;
    missed: { shop_id: number; name: string | null; lon: number | null; lat: number | null }[] };
};

/** Shops with a position as map points; `kind` colours them (visited, outside the market, missed). */
export function shopPoints(shops: { name: string | null; lon: number | null; lat: number | null; outside?: boolean }[]): GeoJSON.FeatureCollection {
  return { type: "FeatureCollection", features: shops.flatMap((s) => s.lon == null || s.lat == null ? [] : [{ type: "Feature" as const,
    geometry: { type: "Point" as const, coordinates: [s.lon, s.lat] }, properties: { name: s.name ?? "", outside: s.outside ? 1 : 0 } }]) };
}

/** "Uttar Bangshikunda (3 of 5 shops), ...": the areas with at least one visit. */
export const coveredAreas = (areas: SrDay["areas"]) => areas.filter((a) => a.visited).map((a) => `${a.name} (${a.visited} of ${a.planned} shops)`).join(", ");

/** Corner points of a fence, to fit the map to it. */
export const fencePoints = (f: GeoJSON.Geometry | null | undefined) => (f?.type === "Polygon" ? (f.coordinates[0] as [number, number][]) : []);

/** Notes the breach report sends with its rows, such as a market without a fence; anything else is ignored. */
export function breachWarnings(data: unknown): string[] {
  const w = (data as { warnings?: unknown } | null)?.warnings;
  return Array.isArray(w) ? w.filter((x): x is string => typeof x === "string") : [];
}
