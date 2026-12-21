// The company's coverage map (GET /field/coverage): every market's border with its salesmen, and shops on no route.
import { paletteFor } from "./palette";
import type { Theme } from "./theme";
import { markFor, fc } from "./supply";

export type CoverMarket = { id: number; name: string; fence: GeoJSON.Geometry | null; salesmen: string | null; shops: number; visited: number };
export type CoverShop = { id: number; name: string; lon: number; lat: number; market_id: number | null; visited: boolean };
export type Coverage = { day: string; markets: CoverMarket[]; shops: CoverShop[] };

export const NO_ROUTE = "#94a3b8";

/** One colour per market, in list order. */
export const marketColours = (m: CoverMarket[], t: Theme = "light") => { const P = paletteFor(t); return new Map(m.map((x, i) => [x.id, P[i % P.length]])); };

export function marketAreas(m: CoverMarket[], t: Theme = "light"): GeoJSON.FeatureCollection {
  const col = marketColours(m, t);
  return fc(m.flatMap((x) => (x.fence ? [{ type: "Feature" as const, geometry: x.fence, properties: { c: col.get(x.id), name: `${x.name}\n${x.salesmen ?? "No salesman today"}` } }] : [])));
}

/** Shops coloured by their market; a shop visited today is green, a shop on no route grey. */
export function coverShops(c: Coverage, t: Theme = "light"): GeoJSON.FeatureCollection {
  const col = marketColours(c.markets, t), mark = markFor(t), none = mark.other;
  return fc(c.shops.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] },
    properties: { name: s.name, c: s.visited ? mark.visited : s.market_id == null ? none : (col.get(s.market_id) ?? none) } })));
}

/** Counts for the cards above the map. */
export function coverStats(c: Coverage) {
  const onRoute = c.shops.filter((s) => s.market_id != null).length;
  return { shops: c.shops.length, onRoute, noRoute: c.shops.length - onRoute, visited: c.shops.filter((s) => s.visited).length,
    staffed: c.markets.filter((m) => m.salesmen).length, markets: c.markets.length };
}
