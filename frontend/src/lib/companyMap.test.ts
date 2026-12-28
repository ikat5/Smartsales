import { describe, expect, it } from "vitest";
import { whatsApp } from "./live";
import { lateOrders, type Stop } from "./srDay";
import { companyMap, withoutPlace, type Territories } from "./territory";
import { target } from "./wayTo";

const fence: GeoJSON.Polygon = { type: "Polygon", coordinates: [[[91, 24], [91.1, 24], [91.1, 24.1], [91, 24]]] };
const d = {
  dealers: [{ id: 1, name: "A", active: true, lon: 91, lat: 24, near: null }, { id: 2, name: "B", active: true, lon: null, lat: null, near: { lon: 91.5, lat: 24.5 } }, { id: 3, name: "C", active: true, lon: null, lat: null, near: null }, { id: 4, name: "Old", active: false, lon: 90, lat: 23 }],
  markets: [{ id: 1, name: "M1", dealer_id: 1, lon: 91, lat: 24, fence }, { id: 2, name: "M2", dealer_id: 2, lon: 91.5, lat: 24.5 }, { id: 3, name: "M3", dealer_id: null, lon: 91.6, lat: 24.6, fence }],
  areas: [{ id: 9, name: "North", dealer_id: 2, boundary: fence }], waiting: [], history: [],
} as unknown as Territories;

describe("the company's map", () => {
  it("shows every working dealer, a guessed place marked, and each area with the name of its dealer", () => {
    const m = companyMap(d);
    expect(m.dealers.map((x) => [x.name, x.guess])).toEqual([["A", false], ["B", true]]);
    expect(m.zones.map((z) => [z.name, z.tone])).toEqual([["North\nB", "mine"], ["M1\nA", "mine"], ["M3\nNo dealer", "none"]]);
    expect(m.dots.map((x) => x.name)).toEqual(["M2\nB"]); // no border: a dot
    expect(withoutPlace(d).map((x) => x.name)).toEqual(["B", "C"]);
  });
  it("quiets the others when one dealer is picked", () => {
    const m = companyMap(d, 1);
    expect(m.dealers.map((x) => x.quiet)).toEqual([false, true]);
    expect(m.zones.map((z) => z.tone)).toEqual(["quiet", "mine", "none"]);
  });
});

it("writes a WhatsApp address from any form of a number", () => {
  for (const p of ["+8801711-000001", "01711000001", "8801711000001"]) expect(whatsApp(p)).toBe("https://wa.me/8801711000001");
});

it("counts an accepted order of an earlier day as late, never one of today or one that waits for the dealer", () => {
  const o = (delivery_day: string, status = "placed") => ({ delivery_day, status });
  expect(lateOrders({ orders: [o("2026-12-19"), o("2026-12-20"), o("2026-12-18", "requested")] } as unknown as Stop, "2026-12-20")).toHaveLength(1);
  expect(lateOrders({} as Stop, "2026-12-20")).toEqual([]);
});

it("leads to the dealer's office before work, not to the market", () => {
  const map = { market: { name: "M", lon: 91, lat: 24, fence: null }, start: { name: "Office", lon: 91.2, lat: 24.2 }, shops: [] };
  expect(target(map, false, null)).toEqual({ key: "start", name: "Office", lon: 91.2, lat: 24.2 });
});
