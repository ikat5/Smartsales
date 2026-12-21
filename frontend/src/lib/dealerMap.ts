// B7 (FR-RTE-03): Pure helpers for the dealer supply map. No React and no network, so Vitest can test them.
import { PALETTE, PALETTE_DARK } from "./palette";
import type { Theme } from "./theme";

export type DealerMapStop = {
  seq: number;
  shop_id: number;
  name: string | null;
  lat: number;
  lon: number;
  owner_name?: string | null;
  phone?: string | null;
};

export type DealerMapRoute = {
  id: number;
  name: string;
  market_id: number;
  market_name: string;
  color: string;
  is_shortcut: boolean;
  line_kind: "road" | "straight_shortcut" | "none";
  note: string | null;
  distance_km: number;
  source_tag?: string | null;
  stops: DealerMapStop[];
  line: [number, number][];
};

export type DealerMapMarket = {
  id: number;
  name: string;
  source_tag?: string | null;
};

export type DealerMapData = {
  dealer: {
    id: number;
    code: string | null;
    name: string | null;
    area: string | null;
    phone: string | null;
    address: string | null;
    source_tag?: string | null;
  };
  markets: DealerMapMarket[];
  routes: DealerMapRoute[];
  bounds: { min_lat: number; min_lon: number; max_lat: number; max_lon: number } | null;
  center: [number, number] | null;
  summary: {
    markets: number;
    routes: number;
    shops: number;
    has_shortcut: boolean;
    total_distance_km: number;
  };
};

export type MapBounds = {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
};

/** Filter routes by optional marketId and/or routeId. */
export function filterRoutes(routes: DealerMapRoute[], marketId: number | null, routeId: number | null): DealerMapRoute[] {
  return routes.filter((r) => (marketId === null || r.market_id === marketId) && (routeId === null || r.id === routeId));
}

/** Return a route's stops strictly ordered by seq ASC, then shop_id ASC. */
export function orderedStops(route: DealerMapRoute): DealerMapStop[] {
  return [...route.stops].sort((a, b) => a.seq - b.seq || a.shop_id - b.shop_id);
}

/** Human-readable stop label with sequence number and safe fallback when name is absent. */
export function formatStopLabel(stop: DealerMapStop): string {
  const clean = (stop.name ?? "").trim();
  return `#${stop.seq} · ${clean || `Shop ${stop.shop_id}`}`;
}

/** Collect all [lon, lat] coordinates for MapLibre fitBounds across visible routes. */
export function fitPoints(routes: DealerMapRoute[]): [number, number][] {
  const pts: [number, number][] = [];
  for (const r of routes) {
    for (const s of orderedStops(r)) pts.push([s.lon, s.lat]);
    for (const [lat, lon] of r.line) pts.push([lon, lat]);
  }
  return pts;
}

/** Compute geographic bounds and [lat, lon] center across visible routes, or null if empty. */
export function computeBounds(routes: DealerMapRoute[]): { bounds: MapBounds; center: [number, number] } | null {
  const pts = fitPoints(routes);
  if (!pts.length) return null;
  let minLon = pts[0][0], maxLon = pts[0][0];
  let minLat = pts[0][1], maxLat = pts[0][1];
  for (const [lon, lat] of pts) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
  return {
    bounds: { minLat, minLon, maxLat, maxLon },
    center: [round6((minLat + maxLat) / 2), round6((minLon + maxLon) / 2)],
  };
}

/** True when any visible route falls back to a straight-line shortcut. */
export function hasShortcutRoutes(routes: DealerMapRoute[]): boolean {
  return routes.some((r) => r.is_shortcut);
}

/** Build GeoJSON features (LineString in [lon, lat] + Point stops in seq order) for MapView. */
/** The server colours routes from `PALETTE` by index; in the dark theme each gets the same slot of `PALETTE_DARK`. */
const routeColour = (c: string, t: Theme) => (t === "dark" && PALETTE.includes(c) ? PALETTE_DARK[PALETTE.indexOf(c)] : c);

export function toMapGeoJson(routes: DealerMapRoute[], theme: Theme = "light"): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const rt of routes) {
    const r = { ...rt, color: routeColour(rt.color, theme) };
    if (r.line.length >= 2) {
      features.push({
        type: "Feature",
        properties: {
          kind: "route",
          routeId: r.id,
          routeName: r.name,
          marketName: r.market_name,
          color: r.color,
          isShortcut: r.is_shortcut,
        },
        geometry: {
          type: "LineString",
          coordinates: r.line.map(([lat, lon]) => [lon, lat]),
        },
      });
    }
    for (const s of orderedStops(r)) {
      features.push({
        type: "Feature",
        properties: {
          kind: "shop",
          routeId: r.id,
          routeName: r.name,
          marketName: r.market_name,
          color: r.color,
          seq: s.seq,
          shopId: s.shop_id,
          name: (s.name ?? "").trim() || `Shop ${s.shop_id}`,
          label: formatStopLabel(s),
          ownerName: s.owner_name ?? "",
          phone: s.phone ?? "",
        },
        geometry: {
          type: "Point",
          coordinates: [s.lon, s.lat],
        },
      });
    }
  }
  return { type: "FeatureCollection", features };
}
