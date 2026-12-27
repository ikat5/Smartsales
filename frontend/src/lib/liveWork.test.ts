import { describe, expect, it, vi } from "vitest";
import { livePoints, minutesSince, type LiveMan } from "./live";
import { bearing, course, glide, rest, walked } from "./moving";
import { areaText, fillAddress, findPlace, type PlaceInfo } from "./place";
import { progress, routeShops, shopState, type RouteShop } from "./routeMap";
import { needWay } from "./wayTo";
import { markAlive, wasInterrupted } from "./workSession";

const at = (lon: number, lat: number) => ({ lon, lat });
const M = 1 / 111_195; // one metre in degrees of latitude

describe("moving marker", () => {
  it("knows the four directions", () => {
    expect([at(91, 25), at(92, 24), at(91, 23), at(90, 24)].map((b) => Math.round(bearing(at(91, 24), b)))).toEqual([0, 90, 180, 270]);
  });
  it("does not turn while the salesman stands, whatever the phone says", () => {
    const first = course(null, { ...at(91, 24), accuracy: 8, heading: 200, speed: 0 });
    expect(first.deg).toBeNull();
    expect(course(first, { ...at(91, 24 + 6 * M), accuracy: 8, heading: 77, speed: 0.2 })).toBe(first); // GPS noise
    const north = course(first, { ...at(91, 24 + 15 * M), accuracy: 8, heading: null, speed: null });
    expect(north.deg).toBeCloseTo(0);
    expect(course(north, { ...at(91, 24 + 30 * M), accuracy: 40 })).toBe(north); // the move is smaller than the error
  });
  it("takes the phone's direction while moving", () => {
    expect(course(null, { ...at(91, 24), accuracy: 8, heading: 123, speed: 1.4 }).deg).toBe(123);
    expect(course(null, { ...at(91, 24), accuracy: 8, heading: NaN, speed: 1.4 }).deg).toBeNull();
  });
  it("glides from one position to the next", () => {
    expect([0, 0.5, 1, 2].map((k) => glide(at(0, 0), at(2, 4), k))).toEqual([at(0, 0), at(1, 2), at(2, 4), at(2, 4)]);
  });
});

describe("the rest of the road", () => {
  const road = [[91, 24], [91, 24 + 100 * M], [91, 24 + 200 * M]];
  it("shrinks along the road and says how far off it the salesman is", () => {
    const r = rest(road, at(91, 24 + 150 * M))!;
    expect([r.share, r.off]).toEqual([expect.closeTo(0.25, 3), expect.closeTo(0, 3)]);
    expect(r.path).toHaveLength(2);
    expect(rest(road, at(91.001, 24 + 50 * M))!.off).toBeGreaterThan(90);
    expect(rest(road, at(91, 25))!.share).toBeCloseTo(0);
  });
  it("needs a road, and bears a road of no length", () => {
    expect(rest([], at(91, 24))).toBeNull();
    expect(rest([[91, 24], [91, 24]], at(91, 24))!.share).toBe(0);
  });
  it("asks for a new way off the road only", () => {
    const last = { key: "2", ...at(91, 24), at: 0, road: true }, far = { key: "2", ...at(91, 24 + 900 * M) };
    expect([needWay(last, far, 60_000, 5), needWay(last, far, 60_000, 50), needWay(last, far, 60_000, null), needWay(last, far, 1_000, 500)]).toEqual([false, true, true, false]);
  });
  it("draws no line across a gap", () => {
    const p = [at(91, 24), at(91, 24 + 100 * M), at(91, 24 + 900 * M), at(91, 24 + 950 * M), at(91, 26)];
    expect(walked(p).map((x) => x.length)).toEqual([2, 2]);
    expect(walked([])).toEqual([]);
  });
});

describe("progress of the route", () => {
  const s = (id: number, visited: boolean, result: RouteShop["result"] = null): RouteShop => ({ id, name: `S${id}`, lon: 91, lat: 24, area: null, visited, visited_at: null, result });
  it("comes from the visits", () => {
    const shops = [s(1, true, "ordered"), s(2, true, "no_order"), s(3, false), s(4, false), s(5, true)];
    expect(routeShops(shops).features.map((f) => f.properties!.st)).toEqual(["ordered", "no_order", "next", "left", "ordered"]);
    expect(progress(shops)).toEqual({ done: 3, n: 5, left: 2, pct: 60 });
    expect(progress([])).toEqual({ done: 0, n: 0, left: 0, pct: 0 });
    expect(shopState(s(1, false), null)).toBe("left");
  });
});

describe("place of a form", () => {
  const p: PlaceInfo = { known: true, area: "Ward 3", upazila: null, city: "Sylhet", district: "Sylhet", division: "Sylhet Division", near: null, address: "Ward 3, Sylhet" };
  it("names each area once and never replaces typed text", () => {
    expect(areaText(p)).toBe("Ward 3, Sylhet, Sylhet Division");
    expect([fillAddress(" ", "", "A"), fillAddress("A", "A", "B"), fillAddress("typed", "A", "B"), fillAddress("A", "A", "")]).toEqual(["A", "B", "typed", "A"]);
  });
  it("asks once for the same place, and again after a failure", async () => {
    let n = 0, ok = false;
    vi.stubGlobal("fetch", async () => { n++; return ok ? Response.json(p) : Response.json({ detail: "x" }, { status: 429 }); });
    await expect(findPlace(at(91, 24))).rejects.toThrow("x");
    ok = true;
    await findPlace(at(91, 24)); await findPlace(at(91.000001, 24));
    expect(n).toBe(2);
    vi.unstubAllGlobals();
  });
});

describe("an interrupted day", () => {
  const box = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  const noon = Date.parse("2027-03-03T06:00:00Z"), min = 60_000;
  it("is a gap of more than five minutes on the same Bangladesh day", () => {
    const s = box();
    expect(wasInterrupted(s, "", false, noon)).toBe(false); // first time
    markAlive(s, noon);
    expect([5, 6, 60 * 13].map((m) => wasInterrupted(s, "", false, noon + m * min))).toEqual([false, true, false]);
  });
  it("is told by the Android app itself", () => {
    const s = box();
    markAlive(s, noon);
    expect([wasInterrupted(s, "", true, noon + 60 * min), wasInterrupted(s, "?resumed=1", true, noon)]).toEqual([false, true]);
  });
});

describe("the dealer's live list", () => {
  it("shows known places only, and marks old ones", () => {
    const m = (id: number, state: LiveMan["state"], lon: number | null) => ({ id, name: "x", state, lon, lat: lon } as LiveMan);
    expect(livePoints([m(1, "online", 1), m(2, "no_contact", 2), m(3, "off", null)]).features.map((f) => f.properties)).toEqual([{ id: 1, name: "x", old: 0 }, { id: 2, name: "x", old: 1 }]);
    expect([minutesSince("2027-03-03T06:00:00Z", "2027-03-03T06:15:59Z"), minutesSince("2027-03-03T06:00:00Z", "2027-03-03T05:00:00Z")]).toEqual([15, 0]);
  });
});
