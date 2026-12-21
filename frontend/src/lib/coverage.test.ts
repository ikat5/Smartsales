import { describe, expect, it } from "vitest";
import { NO_ROUTE, coverShops, coverStats, marketAreas, type Coverage } from "./coverage";
import { PALETTE, PALETTE_DARK } from "./palette";
import { MARK, MARK_DARK } from "./supply";

const sq: GeoJSON.Geometry = { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
const C: Coverage = {
  day: "2026-12-21",
  markets: [{ id: 5, name: "A", fence: sq, salesmen: "Emon", shops: 2, visited: 1 }, { id: 6, name: "B", fence: null, salesmen: null, shops: 0, visited: 0 }],
  shops: [{ id: 1, name: "s1", lon: 0, lat: 0, market_id: 5, visited: true }, { id: 2, name: "s2", lon: 1, lat: 1, market_id: 5, visited: false },
    { id: 3, name: "s3", lon: 2, lat: 2, market_id: null, visited: false }],
};

describe("coverage", () => {
  it("draws only markets with a border, named with today's salesman or a gap", () => {
    expect(marketAreas(C.markets).features.map((f) => [f.properties!.name, f.properties!.c])).toEqual([["A\nEmon", PALETTE[0]]]);
    expect(marketAreas([{ ...C.markets[0], salesmen: null }]).features[0].properties!.name).toBe("A\nNo salesman today");
  });
  it("colours shops: visited green, on a route by market, on no route grey", () =>
    expect(coverShops(C).features.map((f) => f.properties!.c)).toEqual([MARK.visited, PALETTE[0], NO_ROUTE]));
  it("uses the dark palette and marks on the dark theme", () =>
    expect(coverShops(C, "dark").features.map((f) => f.properties!.c)).toEqual([MARK_DARK.visited, PALETTE_DARK[0], MARK_DARK.other]));
  it("counts shops on and off routes, and markets with a salesman", () => {
    expect(coverStats(C)).toEqual({ shops: 3, onRoute: 2, noRoute: 1, visited: 1, staffed: 1, markets: 2 });
    expect(coverStats({ day: "", markets: [], shops: [] })).toEqual({ shops: 0, onRoute: 0, noRoute: 0, visited: 0, staffed: 0, markets: 0 });
  });
});
