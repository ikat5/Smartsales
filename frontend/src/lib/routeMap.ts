// The SR's own route map (GET /field/sr/route-map): planned line, walked line and numbered shops.
import { fc, lineFeature } from "./supply";

export type RouteShop = { id: number; name: string; lon: number; lat: number; area: string | null; visited: boolean; visited_at: string | null; result?: "open" | "ordered" | "no_order" | null; moved_from?: string | null; missed_days?: number; picture?: string | null };
export type RouteMap = {
  demo: boolean; market: { name: string; lon?: number | null; lat?: number | null; fence: GeoJSON.Geometry | null } | null;
  start?: { name: string; lon: number; lat: number } | null; // where work starts: the dealer's office, else the market's start point
  shops: RouteShop[]; path: { ts: string; lon: number; lat: number; accuracy?: number | null; heading?: number | null; speed?: number | null }[];
  plan_paths?: number[][][]; visit_path?: number[][]; // along real roads; empty when no road is known
};

/** Lines with at least two points. */
export const lines = (paths: number[][][]) => fc(paths.filter((p) => p.length > 1).map((p) => lineFeature(p)));

/** The planned route: the server's road lines, never a straight one. */
export const routeLine = (d: Pick<RouteMap, "plan_paths">) => lines(d.plan_paths ?? []);

/** `st`: ordered, no_order, open (the salesman is inside), next (the first one left) or left. The state comes from the visits, never from the position. */
export function shopState(s: RouteShop, next: RouteShop | null): "ordered" | "no_order" | "open" | "next" | "left" {
  return s.visited ? s.result ?? "ordered" : s.id === next?.id ? "next" : "left";
}
export const routeShops = (shops: RouteShop[]) => {
  const next = nextShop(shops);
  return fc(shops.map((s, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { id: s.id, name: s.name, n: String(i + 1), v: s.visited ? 1 : 0, m: s.moved_from ? 1 : 0, st: shopState(s, next) } })));
};
export const progress = (shops: RouteShop[]) => { const done = shops.filter((s) => s.visited).length; return { done, n: shops.length, left: shops.length - done, pct: percent(done, shops.length) }; };
export const percent = (done: number, n: number) => (n ? Math.round((100 * done) / n) : 0);

/** The road through the visited shops in the order of their visits. */
export const visitedLine = ({ visit_path }: Pick<RouteMap, "visit_path">) => lines([visit_path ?? []]);

/** Where the SR is now: the last stored point. */
export const herePoint = (path: RouteMap["path"]) =>
  fc(path.slice(-1).map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: {} })));

/** The place where the day starts. A market can have no shops yet; its map still shows this. */
export const startOf = (d: Pick<RouteMap, "market" | "start">): RouteMap["market"] => (d.start ? { ...d.start, fence: null } : d.market);
export const startPoint = (m: RouteMap["market"]) =>
  fc(m?.lon == null || m.lat == null ? [] : [{ type: "Feature", geometry: { type: "Point", coordinates: [m.lon, m.lat] }, properties: { name: m.name } }]);

/** The first shop of the route that is not visited yet. */
export const nextShop = (shops: RouteShop[]) => shops.find((s) => !s.visited) ?? null;
