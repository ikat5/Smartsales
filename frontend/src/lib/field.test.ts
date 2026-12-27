import { describe, expect, it } from "vitest";
import { EMPTY_MARKET, hhmm, marketBody, move, parseGeoJsonText, routeGeoJson, startPoint, type MarketDetail } from "./field";

const ok = { ...EMPTY_MARKET, name: " Bazar ", lat: "24.9", lon: "91.8", radius: "150" };

describe("marketBody", () => {
  it("builds the request body", () => {
    expect(marketBody(ok)).toEqual({ ok: true, body: { name: "Bazar", lat: 24.9, lon: 91.8, start_radius_m: 150, work_start: "09:00", work_end: "17:00" } });
  });
  it("leaves an empty radius and empty hours as null", () => {
    expect(marketBody({ ...ok, radius: "", start: "", end: "" })).toMatchObject({ ok: true, body: { start_radius_m: null, work_start: null, work_end: null } });
  });
  it.each([
    [{ name: "  " }, "name"], [{ lat: "" }, "Latitude"], [{ lat: "91" }, "Latitude"], [{ lat: "abc" }, "Latitude"],
    [{ lon: "-181" }, "Longitude"], [{ radius: "0" }, "radius"], [{ radius: "1.5" }, "radius"], [{ radius: "5001" }, "radius"],
    [{ start: "17:00", end: "09:00" }, "Working hours"], [{ start: "09:00", end: "09:00" }, "Working hours"],
  ])("rejects %j", (patch, word) => {
    const r = marketBody({ ...ok, ...patch });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain(word);
  });
  it("accepts the exact limits", () => {
    expect(marketBody({ ...ok, lat: "-90", lon: "180", radius: "5000" }).ok).toBe(true);
  });
});

describe("startPoint", () => {
  it("is the point of the form, or nothing while the numbers are not a place", () => {
    expect(startPoint({ lat: "24.9", lon: "91.8" }).features[0].geometry).toEqual({ type: "Point", coordinates: [91.8, 24.9] });
    for (const f of [{ lat: "", lon: "" }, { lat: "24.9", lon: "" }, { lat: "91", lon: "91.8" }, { lat: "x", lon: "1" }]) expect(startPoint(f).features).toEqual([]);
  });
});

const detail: MarketDetail = {
  id: 1, name: "M", lat: 24.8, lon: 91.8, start_radius_m: 100, fence_source: "auto",
  fence: { type: "Polygon", coordinates: [[[91.7, 24.7], [91.9, 24.7], [91.9, 24.9], [91.7, 24.9], [91.7, 24.7]]] },
  routes: [
    { id: 1, name: "A", path: [[91.81, 24.81], [91.815, 24.83], [91.82, 24.82]], shops: [{ seq: 2, shop_id: 2, ext_id: "S2", name: null, owner_name: null, phone: null, lon: 91.82, lat: 24.82 }, { seq: 1, shop_id: 1, ext_id: "S1", name: null, owner_name: null, phone: null, lon: 91.81, lat: 24.81 }] },
    { id: 2, name: "B", shops: [{ seq: 1, shop_id: 3, ext_id: "S3", name: null, owner_name: null, phone: null, lon: 91.83, lat: 24.83 }] },
  ],
};

describe("routeGeoJson", () => {
  const kinds = routeGeoJson(detail).features.map((f) => f.properties?.kind);
  it("has the fence, the start point, every shop and one line per route with a road", () => {
    expect(kinds.filter((k) => k === "fence")).toHaveLength(1);
    expect(kinds.filter((k) => k === "start")).toHaveLength(1);
    expect(kinds.filter((k) => k === "shop")).toHaveLength(3);
    expect(kinds.filter((k) => k === "route")).toHaveLength(1);
  });
  it("draws the road, never a straight line", () => {
    const line = routeGeoJson(detail).features.find((f) => f.properties?.kind === "route")!.geometry as GeoJSON.LineString;
    expect(line.coordinates).toEqual([[91.81, 24.81], [91.815, 24.83], [91.82, 24.82]]);
    const none = { ...detail, routes: detail.routes.map((r) => ({ ...r, path: [] })) };
    expect(routeGeoJson(none).features.some((f) => f.properties?.kind === "route")).toBe(false);
  });
  it("copes with no fence and no routes", () => {
    const f = routeGeoJson({ ...detail, fence: null, routes: [] }).features;
    expect(f.map((x) => x.properties?.kind)).toEqual(["start"]);
  });
});

describe("move", () => {
  it("swaps neighbours and stays put at the ends", () => {
    expect(move([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 1, 1)).toEqual([1, 3, 2]);
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(move([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
    expect(move([], 0, 1)).toEqual([]);
  });
  it("does not change the list it was given", () => {
    const a = [1, 2];
    move(a, 0, 1);
    expect(a).toEqual([1, 2]);
  });
});

describe("parseGeoJsonText and hhmm", () => {
  it("parses JSON and explains bad text", () => {
    expect(parseGeoJsonText('{"type":"Polygon"}')).toEqual({ ok: true, body: { type: "Polygon" } });
    const bad = parseGeoJsonText("not json");
    expect(!bad.ok && bad.error).toContain("not valid JSON");
  });
  it("trims seconds off a time", () => {
    expect(hhmm("09:00:00")).toBe("09:00");
    expect(hhmm(null)).toBe("");
  });
});
