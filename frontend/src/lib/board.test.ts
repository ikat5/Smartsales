import { describe, expect, it } from "vitest";
import { BOARD_ORDER, groupOrders, orderTimeline, totals } from "./board";
import type { DealerOrder } from "./delivery";

const o = (p: Partial<DealerOrder>): DealerOrder => ({
  id: 1, order_no: "A1", order_day: "2027-03-01", delivery_day: "2027-03-02", status: "placed", dealer_id: 1, salesman_id: 1,
  salesman_name: "Sumon", shop_id: 1, shop_name: "S", shop_owner: null, shop_phone: null, route_id: null, route_name: null,
  market_name: null, ordered_qty: 1, delivered_qty: 0, ordered_total_value: 100, delivered_total_value: 0, collected_amount: null,
  delivery: null, lines: [], returns: [], source_tag: "real", ...p,
});
const delivery = { order_id: 1, delivered_at: "2027-03-02T10:00:00Z", collected_amount: 50, entered_by: "Rahim", source_tag: "real" };
const ret = { id: 1, day: "2027-03-02", product_id: 1, sku: "B", product_name: "Biscuit", qty: 2, reason: "damaged", note: null, entered_role: "dealer", source_tag: "real" };

describe("groupOrders", () => {
  it("has every status, empty when none", () => {
    const g = groupOrders([]);
    expect(Object.keys(g).sort()).toEqual([...BOARD_ORDER].sort());
    expect(BOARD_ORDER.every((s) => g[s].length === 0)).toBe(true);
  });
  it("groups and sorts by delivery day then order no", () => {
    const g = groupOrders([
      o({ id: 1, order_no: "B", delivery_day: "2027-03-03" }),
      o({ id: 2, order_no: "C", delivery_day: "2027-03-02" }),
      o({ id: 3, order_no: "A", delivery_day: "2027-03-02" }),
      o({ id: 4, status: "delivered" }),
    ]);
    expect(g.placed.map((x) => x.id)).toEqual([3, 2, 1]);
    expect(g.delivered.map((x) => x.id)).toEqual([4]);
  });
});

describe("orderTimeline", () => {
  it("placed order: placed, due", () => {
    const t = orderTimeline(o({}));
    expect(t.map((e) => e.key)).toEqual(["placed", "due"]);
    expect(t[0].detail).toBe("Sumon");
  });
  it("delivered order adds delivered with who entered it", () => {
    const t = orderTimeline(o({ status: "delivered", delivery }));
    expect(t.map((e) => e.key)).toEqual(["placed", "due", "delivered"]);
    expect(t[2].detail).toContain("Rahim");
  });
  it("part delivered with a return has 4 events, oldest first", () => {
    const t = orderTimeline(o({ status: "part_delivered", delivery, returns: [ret] }));
    expect(t.map((e) => e.key)).toEqual(["placed", "due", "part_delivered", "returned"]);
  });
  it("sorts a return dated before the delivery stamp's day correctly", () => {
    const t = orderTimeline(o({ status: "part_delivered", delivery, returns: [{ ...ret, day: "2027-03-01" }] }));
    expect(t.map((e) => e.key)).toEqual(["placed", "returned", "due", "part_delivered"]);
  });
});

describe("totals", () => {
  it("sums, null collected counts as 0", () => {
    expect(totals([o({ ordered_total_value: 100, delivered_total_value: 60, collected_amount: 50 }), o({ ordered_total_value: 20, collected_amount: null })]))
      .toEqual({ ordered: 120, delivered: 60, collected: 50 });
    expect(totals([])).toEqual({ ordered: 0, delivered: 0, collected: 0 });
  });
});
