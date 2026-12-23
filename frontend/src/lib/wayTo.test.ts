import { describe, expect, it } from "vitest";
import { translate } from "./i18n";
import { betterWay, distanceText, inView, metres, needWay, roadLine, target } from "./wayTo";

const shop = (id: number, visited = false) => ({ id, name: `Shop ${id}`, lon: 91 + id, lat: 24, area: null, visited, visited_at: null });
const market = { name: "Panshi", lon: 91.87, lat: 24.9, fence: null };

describe("way to the next place", () => {
  it("leads to the market first, then to the next shop, and to a picked shop at any time", () => {
    const d = { market, shops: [shop(1, true), shop(2), shop(3)] };
    expect(target(d, false, null)?.key).toBe("start");
    expect(target(d, true, null)?.key).toBe("2");
    expect(target(d, false, 3)?.key).toBe("3");
    expect(target(d, true, 99)?.key).toBe("2"); // a shop of yesterday's market
  });
  it("handles a market without shops, without a start, and a finished route", () => {
    expect(target({ market, shops: [] }, true, null)?.key).toBe("start");
    expect(target({ market: { ...market, lon: null, lat: null }, shops: [shop(2)] }, false, null)?.key).toBe("2");
    expect(target({ market, shops: [shop(1, true)] }, true, null)).toBeNull();
    expect(target({ market: null, shops: [] }, false, null)).toBeNull();
  });
  it("asks again only for another place, or after 50 m and 20 s", () => {
    const last = { key: "2", lon: 88.85, lat: 25.93, at: 0, road: true }, far = { key: "2", lon: 88.851, lat: 25.93 };
    expect(metres(last, far)).toBeCloseTo(100, 0);
    expect(needWay(null, far, 0)).toBe(true);
    expect(needWay(last, { ...last, key: "3" }, 1)).toBe(true);
    expect(needWay(last, far, 19_999)).toBe(false);
    expect(needWay(last, far, 20_000)).toBe(true);
    expect(needWay(last, last, 60_000)).toBe(false);
    expect(needWay({ ...last, road: false }, last, 20_000)).toBe(true); // it failed: try again, also when standing still
  });
  it("draws roads only, and keeps a road way when the road server stops answering", () => {
    const road = { key: "2", km: 3, minutes: 4, kind: "road", path: [[88, 25], [88.1, 25.1], [88.2, 25]] };
    const straight = { ...road, minutes: null, kind: "straight line", path: [[88, 25], [88.2, 25]] };
    expect([roadLine(road), roadLine(straight), roadLine(null)]).toEqual([road.path, [], []]);
    expect(betterWay(road, straight)).toBe(road);
    expect(betterWay(straight, road)).toBe(road);
    expect(betterWay({ ...road, key: "3" }, straight)).toBe(straight);
  });
  it("writes metres under 1 km, and Bengali digits", () => {
    const t = (k: Parameters<typeof translate>[1], v?: Record<string, string>) => translate("en", k, v);
    expect([0, 0.85, 3.14, 239.7].map((km) => distanceText(km, t, "en"))).toEqual(["0 m", "850 m", "3.1 km", "240 km"]);
    expect(distanceText(3.14, t, "bn")).toBe("৩.১ km");
  });
  it("sees a place at the edge as out of view", () => {
    expect(inView({ lon: 5, lat: 5 }, [0, 0, 10, 10])).toBe(true);
    expect(inView({ lon: 9.9, lat: 5 }, [0, 0, 10, 10])).toBe(false);
  });
});
