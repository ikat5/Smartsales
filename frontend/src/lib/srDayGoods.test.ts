import { describe, expect, it } from "vitest";
import { closingGap, type GoodsOfDay } from "./dealerOps";
import { goodsBoxes, inTab } from "./srDay";

const g = (x: Partial<GoodsOfDay>): GoodsOfDay => ({ product_id: 1, name: "Soap", price: 50, before: 0, received: 0, normal: 0, extra: 0, delivered: 0, normal_delivered: 0, extra_delivered: 0, handed_back: 0, lost: 0, remaining: 0,
  normal_amount: null, extra_amount: null, delivered_amount: null, normal_delivered_amount: null, extra_delivered_amount: null, remaining_amount: null, handed_back_amount: null, ...x });

describe("the two boxes of goods", () => {
  it("keeps planned and extra goods apart, and both add up to what is left", () => {
    const { normal, extra } = goodsBoxes([g({ normal: 20, extra: 10, delivered: 22, normal_delivered: 20, extra_delivered: 2, remaining: 8, normal_amount: 1000, normal_delivered_amount: 1000, extra_amount: 500, extra_delivered_amount: 100 })]);
    expect(normal.rows).toEqual([{ id: 1, name: "Soap", got: 20, gone: 20, left: 0, back: 0 }]);
    expect(extra.rows).toEqual([{ id: 1, name: "Soap", got: 10, gone: 2, left: 8, back: 0 }]);
    expect([normal.got_amount, normal.gone_amount, extra.got_amount, extra.gone_amount]).toEqual([1000, 1000, 500, 100]);
  });
  it("shows what was handed back or lost, never below zero", () => {
    expect(goodsBoxes([g({ normal: 10, normal_delivered: 4, handed_back: 5, lost: 1, remaining: 0 })]).normal.rows[0]).toMatchObject({ left: 0, back: 6 });
    expect(goodsBoxes([])).toMatchObject({ normal: { rows: [] }, extra: { rows: [] } });
  });
});

describe("the hand-in", () => {
  const book = { cash: 1500.5, stock: [{ product_id: 1, name: "Soap", qty: 9 }, { product_id: 2, name: "Tea", qty: 3 }] };
  it("shows the difference while the count is typed; an empty field is not a zero", () => {
    expect(closingGap(book, null, {})).toEqual({ cash: 0, pieces: 0 });
    expect(closingGap(book, 1450.25, { 1: "8", 2: "4" })).toEqual({ cash: -50.25, pieces: 2 });
    expect(closingGap(book, 0, { 1: "0" })).toEqual({ cash: -1500.5, pieces: 9 });
  });
});

describe("the lists of orders", () => {
  const o = (status: "requested" | "placed" | "part_delivered" | "delivered" | "cancelled", rest_open = false, order_day = "2027-03-01") => ({ status, rest_open, order_day });
  const tabs = (x: ReturnType<typeof o>) => (["new", "bring", "part", "done", "gone"] as const).filter((t) => inTab(x, t, "2027-03-03"));
  it("puts each order in one delivery list, and today's orders also under new", () => {
    expect(tabs(o("requested", false, "2027-03-03"))).toEqual(["new", "bring"]);
    expect([o("placed"), o("part_delivered", true), o("part_delivered"), o("delivered"), o("cancelled")].map(tabs)).toEqual([["bring"], ["part"], ["done"], ["done"], ["gone"]]);
  });
});
