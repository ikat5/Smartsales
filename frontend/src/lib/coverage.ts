// The company's coverage map (GET /field/coverage): every market's border with its salesmen, and shops on no route.
import { PALETTE } from "./palette";
import { MARK, fc } from "./supply";

export type CoverMarket = { id: number; name: string; fence: GeoJSON.Geometry | null; salesmen: string | null; shops: number; visited: number };
export type CoverShop = { id: number; name: string; lon: number; lat: number; market_id: number | null; visited: boolean };
export type Coverage = { day: string; markets: CoverMarket[]; shops: CoverShop[] };

export const NO_ROUTE = "#94a3b8";

/** One colour per market, in list order. */
export const marketColours = (m: CoverMarket[]) => new Map(m.map((x, i) => [x.id, PALETTE[i % PALETTE.length]]));

export function marketAreas(m: CoverMarket[]): GeoJSON.FeatureCollection {
  const col = marketColours(m);
  return fc(m.flatMap((x) => (x.fence ? [{ type: "Feature" as const, geometry: x.fence, properties: { c: col.get(x.id), name: `${x.name}\n${x.salesmen ?? "No salesman today"}` } }] : [])));
}

/** Shops coloured by their market; a shop visited today is green, a shop on no route grey. */
export function coverShops(c: Coverage): GeoJSON.FeatureCollection {
  const col = marketColours(c.markets);
  return fc(c.shops.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] },
    properties: { name: s.name, c: s.visited ? MARK.visited : s.market_id == null ? NO_ROUTE : (col.get(s.market_id) ?? NO_ROUTE) } })));
}

/** Counts for the cards above the map. */
export function coverStats(c: Coverage) {
  const onRoute = c.shops.filter((s) => s.market_id != null).length;
  return { shops: c.shops.length, onRoute, noRoute: c.shops.length - onRoute, visited: c.shops.filter((s) => s.visited).length,
    staffed: c.markets.filter((m) => m.salesmen).length, markets: c.markets.length };
}
