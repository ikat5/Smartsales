import { describe, expect, it } from "vitest";
import { herePoint, nextShop, routeLine, routeShops, visitedLine, type RouteShop } from "./routeMap";

const shop = (id: number, visited = false): RouteShop => ({ id, name: `Shop ${id}`, lon: 91 + id, lat: 24, area: null, visited, visited_at: null });

describe("route map", () => {
  it("joins the shops in route order and needs two of them", () => {
    expect((routeLine({ shops: [shop(2), shop(1)] }).features[0].geometry as GeoJSON.LineString).coordinates).toEqual([[93, 24], [92, 24]]);
    expect(routeLine({ shops: [shop(1)] }).features).toEqual([]);
  });
  it("numbers the shops by their place on the route, not by their id", () =>
    expect(routeShops([shop(7, true), shop(3)]).features.map((f) => [f.properties!.n, f.properties!.v])).toEqual([["1", 1], ["2", 0]]));
  it("stands at the last point, or nowhere", () => {
    expect((herePoint([{ ts: "a", lon: 1, lat: 2 }, { ts: "b", lon: 3, lat: 4 }]).features[0].geometry as GeoJSON.Point).coordinates).toEqual([3, 4]);
    expect(herePoint([]).features).toEqual([]);
  });
  it("joins the visited shops in visit order, not route order", () => {
    const at = (s: RouteShop, t: string) => ({ ...s, visited: true, visited_at: t });
    expect((visitedLine({ shops: [at(shop(1), "2026-12-21T10:05"), shop(2), at(shop(3), "2026-12-21T10:01")] }).features[0].geometry as GeoJSON.LineString).coordinates).toEqual([[94, 24], [92, 24]]);
    expect(visitedLine({ shops: [at(shop(1), "x"), shop(2)] }).features).toEqual([]);
  });
  it("uses the server's road lines when it sends them", () => {
    const road = [[91, 24], [91.5, 24.2], [92, 24]];
    expect((routeLine({ shops: [shop(1)], plan_paths: [road, [[1, 1]]] }).features.map((f) => (f.geometry as GeoJSON.LineString).coordinates))).toEqual([road]);
    expect((visitedLine({ shops: [], visit_path: road }).features[0].geometry as GeoJSON.LineString).coordinates).toEqual(road);
  });
  it("next is the first shop without a visit", () => {
    expect(nextShop([shop(1, true), shop(2), shop(3)])?.id).toBe(2);
    expect(nextShop([shop(1, true)])).toBeNull();
  });
});
