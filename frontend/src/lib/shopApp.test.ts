import { describe, expect, it } from "vitest";
import type { ShopOrder } from "./shop";
import { isOpenOrder, loadCart, oftenFirst, readCart, saveCart, steps } from "./shopApp";

const order = (status: ShopOrder["status"], events: string[], x: Partial<ShopOrder> = {}) => ({ status, lines: [], events: events.map((s, i) => ({ status: s, ts: `t${i}`, actor_role: "shop", reason: null })), ...x }) as unknown as ShopOrder;
const line = (product_id: number) => ({ product_id, name: "", qty: 1, unit_price: 1, delivered_qty: null });

describe("the cart on the phone", () => {
  it("reads back what was kept and drops nonsense", () => {
    expect(readCart(JSON.stringify({ cart: { 1: { qty: 3, refused: true }, 2: { qty: 0 }, x: { qty: 2 }, 3: { qty: 1.5 } }, key: "k" }))).toEqual({ cart: { 1: { qty: 3, refused: false } }, key: "k" });
    for (const bad of [null, "", "{", "null", "[]", '{"cart":null}']) expect(readCart(bad)).toEqual({ cart: {}, key: null });
  });
  it("works without a store in the browser", () => {
    expect(() => saveCart("u", { cart: {}, key: null })).not.toThrow();
    expect(loadCart("u")).toEqual({ cart: {}, key: null });
  });
});

it("puts what the shop orders often first, without cancelled orders", () => {
  const p = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  const r = oftenFirst(p, [order("delivered", [], { lines: [line(3), line(2)] }), order("placed", [], { lines: [line(3), line(9)] }), order("cancelled", [], { lines: [line(4)] })]);
  expect(r.list.map((x) => x.id)).toEqual([3, 2, 1, 4]);
  expect(r.often).toBe(2);
  expect(oftenFirst([], [])).toEqual({ list: [], often: 0 });
});

describe("the steps of an order", () => {
  const st = (o: ShopOrder, before: number | null = null) => steps({ order: o, before }).map((s) => `${s.key}:${s.state}`);
  it("goes from sent to arrived", () => {
    expect(st(order("requested", ["requested"]))).toEqual(["sent:done", "accepted:now", "way:left", "arrived:left"]);
    expect(st(order("placed", ["requested", "placed"]))).toEqual(["sent:done", "accepted:done", "way:left", "arrived:left"]);
    expect(st(order("placed", ["requested", "placed"]), 2)[2]).toBe("way:now");
    expect(st(order("delivered", ["requested", "placed", "delivered"]))).toEqual(["sent:done", "accepted:done", "way:done", "arrived:done"]);
    expect(steps({ order: order("delivered", ["requested", "placed", "delivered"]), before: null })[3].at).toBe("t2");
  });
  it("stays open while a rest is still to come", () => {
    expect(st(order("part_delivered", ["placed", "part_delivered"], { rest_open: true }))[3]).toBe("arrived:left");
    expect(st(order("part_delivered", ["placed", "part_delivered"], { rest_open: false }))[3]).toBe("arrived:done");
  });
  it("ends a cancelled order at the cancellation", () => {
    expect(st(order("cancelled", ["requested", "cancelled"]))).toEqual(["sent:done", "cancelled:now"]);
    expect(st(order("cancelled", ["requested", "placed", "cancelled"]))).toHaveLength(3);
  });
});

it("knows which orders still wait", () => {
  expect([order("requested", []), order("placed", []), order("part_delivered", [], { rest_open: true }), order("part_delivered", []), order("delivered", []), order("cancelled", [])].map(isOpenOrder)).toEqual([true, true, true, false, false, false]);
});
