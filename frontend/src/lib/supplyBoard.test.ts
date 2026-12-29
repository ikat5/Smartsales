import { describe, expect, it } from "vitest";
import { buildDeliveryPayload, initDeliveryDraft, missingValue, validateDeliveryDraft, type ToDeliver } from "./delivery";
import type { CompanyOrder } from "./dealerApp";
import { goodsSums, measureMoney, stillComing, topOf, urgentFirst, type BoardProduct } from "./supplyBoard";
import { partLines, type Arrival } from "./trading";

const p = (id: number, x: Partial<BoardProduct>): BoardProduct => ({ id, name: `P${id}`, picture: null, case_size: 12, price: 10, store: 0, with_salesmen: 0, free: 0, coming: 0, ordered: 0, delivered_today: 0, days_left: null, suggested: 0, suggested_qty: 0, state: "ok", ordered_amount: 0, store_amount: 0, with_salesmen_amount: 0, suggested_qty_amount: 0, ...x });

describe("the product board", () => {
  it("puts what is out on top, then what shops want most", () => {
    expect(urgentFirst([p(1, { ordered: 5 }), p(2, { state: "low" }), p(3, { state: "out" }), p(4, { ordered: 9 }), p(5, { state: null })]).map((x) => x.id)).toEqual([3, 2, 4, 1, 5]);
  });
  it("shows only products with something of the measure, the most first", () => {
    const ps = [p(1, { ordered: 5, store: 1, with_salesmen: 3, store_amount: 10, with_salesmen_amount: 30 }), p(2, { ordered: 9 }), p(3, {})];
    expect(topOf(ps, "demand").map((x) => x.id)).toEqual([2, 1]);
    expect([topOf(ps, "stock").map((x) => x.id), measureMoney(ps[0], "stock"), topOf(ps, "buy")]).toEqual([[1], 40, []]);
  });
  it("counts an order as coming until everything is received", () => {
    const o = (status: string, complete = false) => ({ status, complete }) as CompanyOrder;
    expect(stillComing([o("asked"), o("sent"), o("sent", true), o("rejected"), o("cancelled")])).toHaveLength(2);
  });
});

describe("goods from the company", () => {
  it("adds pieces and money of every step, without cancelled orders", () => {
    const line = { product_id: 1, name: "S", cartons: 10, price: 120, case_size: 12, approved: 8, sent: 8, received: 60, remaining: 36 };
    const g = goodsSums([{ status: "sent", lines: [line] }, { status: "cancelled", lines: [{ ...line, approved: null, sent: 0, received: 0, remaining: 0 }] }] as unknown as CompanyOrder[]);
    expect(g).toEqual({ asked: { qty: 120, amount: 1200 }, approved: { qty: 96, amount: 960 }, sent: { qty: 96, amount: 960 }, got: { qty: 60, amount: 600 }, coming: { qty: 36, amount: 360 } });
  });
});

describe("a part delivery", () => {
  const order: ToDeliver = { id: 1, order_no: "A", lines: [{ product_id: 1, sku: "s", product_name: "Soap", qty: 20, unit_price: 50, delivered_qty: null }] };
  const draft = (n: number, x = {}) => { const d = initDeliveryDraft(order); d.lines[1].delivered_qty = n; return { ...d, ...x }; };
  it("keeps the rest pending with its value, unless it is closed on purpose", () => {
    expect(missingValue(order, draft(15))).toBe(250);
    expect(buildDeliveryPayload(order, draft(15))).not.toHaveProperty("close_rest");
    expect(buildDeliveryPayload(order, draft(15, { close_rest: true, next_day: "2027-01-01" }))).toMatchObject({ close_rest: true });
    expect(buildDeliveryPayload(order, draft(20, { close_rest: true }))).not.toHaveProperty("close_rest");
  });
  it("is not a delivery when nothing was delivered", () => {
    expect(validateDeliveryDraft(order, draft(0), [])).toEqual([{ kind: "nothing" }]);
  });
});

describe("a part of the company's goods", () => {
  const a: Arrival = { day: "2027-03-03", lines: [{ product_id: 1, name: "S", cartons: 10, sent: 100, received: 60, remaining: 40 }, { product_id: 2, name: "T", cartons: 1, sent: 10, received: 0, remaining: 10 }] };
  it("takes the typed products only and never more than what is to come", () => {
    expect(partLines(a, {})).toBeNull();
    expect(partLines(a, { 1: "৪০" })).toEqual({ lines: [{ product_id: 1, qty: 40, damaged: 0 }], many: false, damaged: false });
    expect(partLines(a, { 1: "41" })?.many).toBe(true);
  });
});
