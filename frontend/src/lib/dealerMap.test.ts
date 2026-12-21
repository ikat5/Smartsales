import { PALETTE, PALETTE_DARK } from "./palette";
import { describe, expect, it } from "vitest";
import {
  computeBounds,
  filterRoutes,
  fitPoints,
  formatStopLabel,
  hasShortcutRoutes,
  orderedStops,
  toMapGeoJson,
  type DealerMapRoute,
} from "./dealerMap";

const ROUTES: DealerMapRoute[] = [
  {
    id: 1,
    name: "Route Alpha",
    market_id: 10,
    market_name: "Zindabazar",
    color: "#0072b2",
    is_shortcut: true,
    line_kind: "straight_shortcut",
    note: "Straight-line shortcut between shops in visit order",
    distance_km: 1.4,
    stops: [
      { seq: 2, shop_id: 20, name: "Second Shop", lat: 24.90, lon: 91.88, owner_name: "Karim", phone: "+8801711111111" },
      { seq: 1, shop_id: 10, name: "First Shop", lat: 24.89, lon: 91.87, owner_name: null, phone: null },
      { seq: 2, shop_id: 15, name: null, lat: 24.895, lon: 91.875, owner_name: null, phone: null },
    ],
    line: [
      [24.89, 91.87],
      [24.895, 91.875],
      [24.90, 91.88],
    ],
  },
  {
    id: 2,
    name: "Route Beta",
    market_id: 20,
    market_name: "Amberkhana",
    color: "#e69f00",
    is_shortcut: false,
    line_kind: "road",
    note: null,
    distance_km: 0.8,
    stops: [
      { seq: 1, shop_id: 30, name: "Single Shop", lat: 24.92, lon: 91.86, owner_name: null, phone: null },
    ],
    line: [],
  },
];

describe("filterRoutes", () => {
  it("returns all routes when no filter is active", () => {
    expect(filterRoutes(ROUTES, null, null)).toHaveLength(2);
  });
  it("filters by marketId and routeId independently or together", () => {
    expect(filterRoutes(ROUTES, 10, null).map((r) => r.id)).toEqual([1]);
    expect(filterRoutes(ROUTES, null, 2).map((r) => r.id)).toEqual([2]);
    expect(filterRoutes(ROUTES, 10, 2)).toEqual([]);
  });
});

describe("orderedStops and formatStopLabel", () => {
  it("orders stops by seq ASC then shop_id ASC without mutating input", () => {
    const out = orderedStops(ROUTES[0]);
    expect(out.map((s) => s.shop_id)).toEqual([10, 15, 20]);
    expect(ROUTES[0].stops[0].shop_id).toBe(20);
  });
  it("formats named and unnamed stops cleanly", () => {
    expect(formatStopLabel(ROUTES[0].stops[1])).toBe("#1 · First Shop");
    expect(formatStopLabel(ROUTES[0].stops[2])).toBe("#2 · Shop 15");
    expect(formatStopLabel({ seq: 3, shop_id: 40, name: "   ", lat: 24.9, lon: 91.8 })).toBe("#3 · Shop 40");
  });
});

describe("computeBounds and fitPoints", () => {
  it("returns null for empty routes or routes without coordinates", () => {
    expect(computeBounds([])).toBeNull();
    expect(computeBounds([{ ...ROUTES[1], stops: [], line: [] }])).toBeNull();
  });
  it("computes bounding box and midpoint center across stops and lines", () => {
    const expected = {
      bounds: { minLat: 24.89, minLon: 91.86, maxLat: 24.92, maxLon: 91.88 },
      center: [24.905, 91.87],
    };
    expect(computeBounds(ROUTES)).toEqual(expected);
    expect(computeBounds([ROUTES[1], ROUTES[0]])).toEqual(expected);
    expect(fitPoints(ROUTES)).toEqual([
      [91.87, 24.89],
      [91.875, 24.895],
      [91.88, 24.9],
      [91.87, 24.89],
      [91.875, 24.895],
      [91.88, 24.9],
      [91.86, 24.92],
    ]);
  });
});

describe("hasShortcutRoutes", () => {
  it("detects whether any visible route uses straight-line shortcuts", () => {
    expect(hasShortcutRoutes(ROUTES)).toBe(true);
    expect(hasShortcutRoutes([ROUTES[1]])).toBe(false);
    expect(hasShortcutRoutes([])).toBe(false);
  });
});

describe("toMapGeoJson", () => {
  it("swaps a PALETTE route colour for its dark slot in the dark theme and leaves other colours", () => {
    const colours = (rs: typeof ROUTES, t: "light" | "dark") => toMapGeoJson(rs, t).features.map((f) => f.properties?.color);
    expect(colours([{ ...ROUTES[0], color: PALETTE[1] }], "dark").every((c) => c === PALETTE_DARK[1])).toBe(true);
    expect(colours([{ ...ROUTES[0], color: PALETTE[1] }], "light").every((c) => c === PALETTE[1])).toBe(true);
    expect(colours([{ ...ROUTES[0], color: "#123456" }], "dark").every((c) => c === "#123456")).toBe(true);
  });
  it("emits LineString in [lon, lat] for routes with >= 2 line points and Point features in seq order", () => {
    const gj = toMapGeoJson(ROUTES);
    const lines = gj.features.filter((f) => f.properties?.kind === "route");
    const shops = gj.features.filter((f) => f.properties?.kind === "shop");
    expect(lines).toHaveLength(1);
    expect(lines[0].geometry).toEqual({
      type: "LineString",
      coordinates: [
        [91.87, 24.89],
        [91.875, 24.895],
        [91.88, 24.9],
      ],
    });
    expect(lines[0].properties).toMatchObject({ color: "#0072b2", isShortcut: true, routeId: 1 });
    expect(shops).toHaveLength(4);
    expect(shops.slice(0, 3).map((f) => f.properties?.shopId)).toEqual([10, 15, 20]);
    expect(shops[0].geometry).toEqual({ type: "Point", coordinates: [91.87, 24.89] });
  });
});
