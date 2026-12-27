import { describe, expect, it } from "vitest";
import { areaOptions, card, chainFeatures, chainLines, circle, dealerCard, depotCard, depotFeatures, dealerFeatures, dist, inArea, inGeometry, initials, potentialWord, shopCard, shopFeatures, spotCard, type Dealer, type Net, type Shop } from "./supply";

const dealer = (o: Partial<Dealer> = {}): Dealer => ({ id: 1, code: "D1", name: "Dealer A", area: "Alpha", address: "Road 1", phone: null, source_tag: "simulated", lon: 91, lat: 24, upazila: "Alpha", district: "D", location: "approximate", location_note: "Centre of Alpha.", shops: 1, factory_leg: { km: 10, kind: "straight line", path: null }, ...o });
const shop = (o: Partial<Shop> = {}): Shop => ({ id: 5, name: "Shop <b>", shop_type: null, source_tag: "real", address: null, lon: 91.1, lat: 24.1, area: "U", upazila: "Alpha", district: "D", route: "R", market: "M", dealer_id: 1, salesmen: ["Rahim"], dealer_leg: { km: 3.5, kind: "road", path: [[91, 24], [91.05, 24.05], [91.1, 24.1]] }, nearest_dealer_id: 1, nearest_dealer_km: 3, ...o });
const net = (o: Partial<Net> = {}): Net => ({ factory: { name: "Factory, X", kind: "factory", address: "X", lon: 90, lat: 23, location_note: "Centre of X." }, depots: [], dealers: [dealer()], shops: [shop()], ...o });

describe("cards", () => {
  it("escape uploaded text and leave out rows without a value", () => {
    const h = card({ title: "<img onerror=x>", kind: "k", color: "red", rows: [["A", null], ["B", ""], ["C", 0], ["D", "<i>"]] });
    expect(h).not.toContain("<img"); expect(h).not.toContain("<i>"); expect(h).not.toContain(">A<"); expect(h).not.toContain(">B<"); expect(h).toContain(">C<");
  });
  it("shop: assigned dealer, distance kind, salesman and the chain", () => {
    const h = shopCard(shop(), net());
    for (const x of ["Dealer A", "3.5 km (road)", "Rahim", "Factory, X → Dealer A → Shop", "(the same)", "U, Alpha, D"]) expect(h).toContain(x);
  });
  it("shop: shows the nearest dealer apart when it is not the assigned one", () => {
    expect(shopCard(shop({ nearest_dealer_id: 2 }), net({ dealers: [dealer(), dealer({ id: 2, name: "Dealer B" })] }))).toContain("Dealer B, 3 km (straight line)");
  });
  it("shop without a dealer says so and has no chain", () => {
    const h = shopCard(shop({ dealer_id: null, dealer_leg: null, salesmen: [] }), net());
    expect(h).toContain("none yet"); expect(h).toContain("none assigned"); expect(h).not.toContain("Supply chain");
  });
  it("dealer and factory name where their position comes from", () => {
    expect(dealerCard(dealer({ address: null }), net())).toContain("not stored");
    expect(dealerCard(dealer(), net())).toContain("simulated data");
    expect(depotCard(net().factory)).toContain("Centre of X.");
    expect(depotCard({ ...net().factory, kind: "planned_warehouse" })).toContain("Planned warehouse");
  });
  it("opportunity: place, potential, nearest dealer and source, reasons and advice", () => {
    const supply = { type: "dealer_nearby" as const, advice: "No new dealer is needed.", distance_kind: "straight line", shops_around: 4, shops_served: 2, around_km: 3, dealer: { id: 1, name: "Dealer A", address: null, area: "Alpha", location: "approximate", km: 4.2 }, source: { name: "Planned warehouse, P", kind: "planned_warehouse", address: "P", km: 12.5 }, factory: { name: "F", address: "X", km: 200 } };
    const t = { label: "L", locality: "Old Bazar", union_or_ward: "U", upazila: "Alpha", district: "D", potential: 85, rank: 2, population: 1200, reasons: ["Dense"], supply };
    const h = spotCard(t, "New opportunity", "Soap");
    for (const x of ["Near Old Bazar", "Top, 85 of 100", "Soap", "4.2 km (straight line)", "(not built yet)", "2 of 4 within 3 km", "Dense", "No new dealer is needed."]) expect(h).toContain(x);
    expect(spotCard({ ...t, supply: { ...supply, dealer: null } }, "Top hotspot", "Soap")).toContain("none on the map");
    expect(spotCard({ ...t, locality: undefined, supply: undefined }, "Top hotspot", "Soap")).not.toContain("Nearest dealer");
  });
});

it("initials, distance and potential words", () => {
  expect([initials("Rahman Cosmetics Store"), initials("(new) shop"), initials("রহিম স্টোর"), initials("  ")]).toEqual(["RC", "NS", "রস", "?"]);
  expect([dist(null), dist(0), dist(2.44, "road")]).toEqual([null, "0 km (straight line)", "2.4 km (road)"]);
  expect([0, 40, 60, 80].map(potentialWord)).toEqual(["Low", "Medium", "High", "Top"]);
});

describe("chain", () => {
  const factoryRoad: [number, number][] = [[90, 23], [90.4, 23.7], [91, 24]];
  const byRoad = (o: Partial<Dealer> = {}) => dealer({ factory_leg: { km: 10, kind: "road", path: factoryRoad }, ...o });
  it("follows the roads from the factory through the dealer to the shop, and leaves out a leg without a road", () => {
    expect(chainLines(byRoad(), shop())).toEqual([factoryRoad, [[91, 24], [91.05, 24.05], [91.1, 24.1]]]);
    expect(chainLines(dealer(), shop({ dealer_leg: { km: 3, kind: "straight line", path: null } }))).toEqual([]);
  });
  it("never joins a shop to a dealer that does not supply it", () => {
    const shops = [shop(), shop({ id: 6, dealer_id: null }), shop({ id: 7, dealer_id: 99, dealer_leg: null })];
    expect(chainFeatures([byRoad()], shops).features.map((f) => [f.properties!.stage, f.properties!.shop])).toEqual([["factory-dealer", undefined], ["dealer-shop", 5]]);
  });
  it("draws no line to a dealer without shops or without a road", () =>
    expect(chainFeatures([byRoad(), byRoad({ id: 2, shops: 0 }), dealer({ id: 3 })], []).features.map((f) => f.properties!.dealer)).toEqual([1]));
  it("makes points only for what has a position", () => {
    expect(dealerFeatures([dealer(), dealer({ lon: null })]).features).toHaveLength(1);
    expect(shopFeatures([shop()]).features).toHaveLength(1);
    expect(depotFeatures(net()).features[0].properties).toMatchObject({ i: 0, kind: "factory" });
  });
});

describe("area filter", () => {
  const rows = [{ upazila: "B", district: "X" }, { upazila: "A", district: "X" }, { upazila: "C", district: "Y" }, { upazila: null, district: null }];
  it("keeps all without a choice and combines both choices", () => {
    expect(rows.filter((r) => inArea(r, "", ""))).toHaveLength(4);
    expect(rows.filter((r) => inArea(r, "X", "A"))).toEqual([rows[1]]);
  });
  it("upazilas follow the district", () => {
    expect(areaOptions(rows, "X").upazilas.map((o) => o.value)).toEqual(["", "A", "B"]);
    expect(areaOptions(rows, "").districts.map((o) => o.value)).toEqual(["", "X", "Y"]);
  });
  it("tells inside, outside and a hole", () => {
    const sq = (a: number, b: number) => [[a, a], [b, a], [b, b], [a, b], [a, a]];
    const g = { type: "Polygon" as const, coordinates: [sq(0, 10), sq(4, 6)] };
    expect([inGeometry(1, 1, g), inGeometry(5, 5, g), inGeometry(11, 1, g), inGeometry(1, 1, null)]).toEqual([true, false, false, false]);
    expect(inGeometry(1, 1, { type: "MultiPolygon", coordinates: [g.coordinates] })).toBe(true);
  });
});

it("a geofence circle has the asked radius", () => {
  const ring = (circle(91, 24, 100).geometry as GeoJSON.Polygon).coordinates[0];
  expect(ring[0]).toEqual(ring[32]);
  expect((ring[8][1] - 24) * 110_574).toBeCloseTo(100, 1);
});
