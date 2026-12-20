import { describe, expect, it } from "vitest";
import { dayDealerCard, dayLegend, dayShopCard, dayShopFeatures, geofences, plannedLine, visitLine, type DayRoute, type DayShop } from "./dayRoute";
import { MARK_DARK } from "./supply";

const shop = (o: Partial<DayShop> = {}): DayShop => ({ shop_id: 1, name: "Shop 1", address: null, area: "U", upazila: "Alpha", lon: 91.1, lat: 24, route: "R", on_market: true, plan_no: 1, visit_no: null, status: "pending", arrived: null, left: null, minutes: null, visit_distance_m: null, visit_point: null, entered_at: null, exited_at: null, source_tag: null, planned_leg: { km: 2, kind: "straight line", path: null, minutes: 8 }, from_previous_km: null, from_dealer_km: 2, from_salesman_km: null, ...o });
const dealer = { id: 9, code: "D9", name: "Dealer", area: "Alpha", address: "Road 1", phone: null, source_tag: "real", lon: 91, lat: 24, upazila: "Alpha", district: "D", location: "approximate", location_note: "Centre of Alpha.", shops: 3, assigned_shops: 2, from_salesman_km: null };
const day = (o: Partial<DayRoute> = {}) => ({ day: "2026-12-19", radius_m: 100, dealer, shops: [shop()], planned: { order: [1], km: 2, kind: "", travel_min: 0, visit_min: 0, tag: "estimated", legs: [{ to: 1, km: 2, kind: "straight line", path: null, minutes: 8 }] }, ...o }) as DayRoute;

describe("shop card", () => {
  it("shows recorded times only for a recorded visit", () => {
    const h = dayShopCard(shop({ status: "verified", arrived: "2026-12-19T04:30:00Z", left: "2026-12-19T04:45:00Z", minutes: 15, visit_distance_m: 12, source_tag: "simulated", from_previous_km: 2.4 }), day());
    for (const x of ["Visited, verified", "10:30", "10:45", "15 min", "2.4 km", "12 m from the shop", "simulated data", "2026-12-19"]) expect(h).toContain(x);
    const none = dayShopCard(shop(), day());
    for (const x of ["Arrival", "Departure", "Visit date"]) expect(none).not.toContain(x);
    expect(none).toContain("From the planned stop before");
  });
  it("an open visit has no departure, and a shop of another market is named as such", () => {
    expect(dayShopCard(shop({ status: "visited", arrived: "2026-12-19T04:30:00Z" }), day())).toContain("not recorded");
    expect(dayShopCard(shop({ on_market: false }), day())).toContain("not in this market");
    expect(dayShopCard(shop(), day({ dealer: null }))).toContain(">none<");
  });
});

it("dealer card names the salesman and their shops", () => expect(dayDealerCard(dealer, "Rahim")).toContain("Rahim"));

describe("map lines", () => {
  it("the plan starts at the dealer and uses a stored road", () => {
    const line = (d: DayRoute) => (plannedLine(d).features[0]?.geometry as GeoJSON.LineString | undefined)?.coordinates;
    expect(line(day())).toEqual([[91, 24], [91.1, 24]]);
    const road = day(); road.planned.legs[0].path = [[91, 24], [91.05, 24.02], [91.1, 24]];
    expect(line(road)).toHaveLength(4);
    expect(line(day({ dealer: null }))).toBeUndefined(); // one shop and no dealer: no line
  });
  it("without a plan the line joins the shops in visit order", () => {
    const shops = [shop(), shop({ shop_id: 2, lon: 91.2 })];
    const line = (order: number[]) => (visitLine({ shops, actual: { order } as DayRoute["actual"] }).features[0]?.geometry as GeoJSON.LineString | undefined)?.coordinates;
    expect(line([2, 1])).toEqual([[91.2, 24], [91.1, 24]]);
    expect(line([1])).toBeUndefined();
  });
  it("numbers follow the plan or the visits; colours follow the status", () => {
    const s = shop({ plan_no: 3, visit_no: 1, status: "missed" });
    expect(dayShopFeatures([s], "plan_no").features[0].properties).toMatchObject({ n: "3", c: "#dc2626" });
    expect(dayShopFeatures([shop({ plan_no: null })], "visit_no").features[0].properties!.n).toBe("");
    expect(geofences({ shops: [s], radius_m: 100 }).features).toHaveLength(1);
  });
});

it("legend lists only the statuses on the map, with counts", () => expect(dayLegend({ verified: 2, missed: 1 }).map((x) => x.label)).toEqual(["Visited, verified (2)", "Missed (1)"]));

it("uses dark marker colours when dark theme is passed", () => {
  const s = shop({ plan_no: 2, status: "missed" });
  expect(dayShopFeatures([s], "plan_no", "dark").features[0].properties?.c).toBe(MARK_DARK.missed);
  expect(geofences({ shops: [s], radius_m: 100 }, "dark").features[0].properties?.c).toBe(MARK_DARK.missed);
  expect(dayLegend({ verified: 1 }, "dark")[0].color).toBe(MARK_DARK.visited);
  expect(dayShopCard(s, day(), "dark")).toContain(MARK_DARK.missed);
  expect(dayDealerCard(dealer, "Rahim", "dark")).toContain(MARK_DARK.dealer);
});
