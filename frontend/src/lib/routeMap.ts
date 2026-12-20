// The SR's own route map (GET /field/sr/route-map): planned line, walked line and numbered shops.
import { fc, lineFeature } from "./supply";

export type RouteShop = { id: number; name: string; lon: number; lat: number; area: string | null; visited: boolean; visited_at: string | null };
export type RouteMap = {
  demo: boolean; market: { name: string; fence: GeoJSON.Geometry | null } | null;
  shops: RouteShop[]; path: { ts: string; lon: number; lat: number }[];
  plan_paths?: number[][][]; visit_path?: number[][]; // along the stored roads, straight where none is stored
};

/** Lines with at least two points. */
export const lines = (paths: number[][][]) => fc(paths.filter((p) => p.length > 1).map((p) => lineFeature(p)));

/** The planned route: the server's road lines, else straight between the shops. */
export const routeLine = (d: Pick<RouteMap, "shops" | "plan_paths">) => (d.plan_paths?.length ? lines(d.plan_paths) : lines([d.shops.map((s) => [s.lon, s.lat])]));

export const routeShops = (shops: RouteShop[]) =>
  fc(shops.map((s, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { id: s.id, name: s.name, n: String(i + 1), v: s.visited ? 1 : 0 } })));

/** The visited shops joined in the order of their visits. */
export const visitedLine = ({ shops, visit_path }: Pick<RouteMap, "shops" | "visit_path">) => {
  if (visit_path?.length) return lines([visit_path]);
  const done = shops.filter((s) => s.visited_at).sort((a, b) => a.visited_at!.localeCompare(b.visited_at!));
  return fc(done.length > 1 ? [lineFeature(done.map((s) => [s.lon, s.lat]))] : []);
};

/** Where the SR is now: the last stored point. */
export const herePoint = (path: RouteMap["path"]) =>
  fc(path.slice(-1).map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: {} })));

/** The first shop of the route that is not visited yet. */
export const nextShop = (shops: RouteShop[]) => shops.find((s) => !s.visited) ?? null;
