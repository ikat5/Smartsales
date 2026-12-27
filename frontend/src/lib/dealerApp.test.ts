import { describe, expect, it } from "vitest";
import type { DayPlan } from "./dayPlan";
import { approval, buyTotal, canSend, curve, movedShops, moveStop, questions, removedPayload, runningLow, type Ask, type BuyProduct } from "./dealerApp";

const ask = (id: number, problem: Ask["problem"], salesman_id = 1): Ask => ({ id, shop_id: id, shop: `S${id}`, salesman_id, salesman: "Kamal", to_salesman_id: 1, from_day: "2027-03-01", to_day: "2027-03-02", missed_days: 1, problem, added_km: null, other: null, later: null });
const line = (product_id: number, qty: number) => ({ product_id, product_name: `P${product_id}`, qty });
const s = (id: number, moved_from: string | null = null) => ({ id, name: `S${id}`, phone: null, market_id: 1, market: "A", owed: 0, promised_day: null, reasons: [], visited: false, moved_from });
const plan = { day: "2027-03-02", status: "auto", auto_at: "", markets: [], rest: [], salesmen: [{ id: 1, name: "K", checked_in: false, market_id: 1, shops: [s(1), s(2, "2027-03-01"), s(3, "2027-03-01")] }] } as DayPlan;

describe("questions", () => {
  it("makes one question of a day that is shared", () => {
    const q = questions([ask(1, "no_work"), ask(2, "no_work"), ask(3, "far"), ask(4, "many", 2)]);
    expect(q.map((x) => [x.id, x.n])).toEqual([[1, 2], [3, 1], [4, 1]]);
    expect(questions([])).toEqual([]);
  });
});

describe("what the dealer can send", () => {
  it("cuts to the free pieces, never below zero", () => {
    const r = canSend([line(1, 10), line(2, 5), line(3, 4), line(4, 1)], new Map([[1, 6], [2, 5], [3, -2]]));
    expect(r.send).toEqual({ 1: 6, 3: 0, 4: 0 });
    expect(r.short.map((x) => [x.product_id, x.qty])).toEqual([[1, 6], [3, 0], [4, 0]]);
  });
  it("checks nothing when no stock is kept", () => expect(canSend([line(1, 10)], null)).toEqual({ send: {}, short: [] }));
});

describe("curve", () => {
  it("needs two days and stays inside", () => {
    expect(curve([], 100, 40)).toBeNull();
    expect(curve([5], 100, 40)).toBeNull();
    const c = curve([0, 10, 5], 100, 40)!;
    expect(c.line.startsWith("M0 40.0")).toBe(true);
    expect(c.end).toEqual([100, 20]);
    expect(curve([0, 0], 100, 40)!.end).toEqual([100, 40]); // no sales: a flat line on the ground
  });
});

describe("the route", () => {
  const d = { 1: { market_id: 1, shops: [1, 2, 3] } };
  it("moves a stop, and ignores a place outside the list", () => {
    expect(moveStop(d, 1, 2, 0)[1].shops).toEqual([3, 1, 2]);
    expect(moveStop(d, 1, 0, 3)).toBe(d);
    expect(moveStop(d, 9, 0, 0)).toBe(d);
  });
  it("sends the reason only for moved shops that are on no list", () => {
    expect(movedShops(plan, 1).map((x) => x.id)).toEqual([2, 3]);
    expect(movedShops(plan, 5)).toEqual([]);
    expect(removedPayload(plan, { 1: { market_id: 1, shops: [2] } }, { 1: "x", 2: "still on", 3: "closed" })).toEqual([{ shop_id: 3, reason: "closed" }]);
    expect(removedPayload(plan, {}, {})).toEqual([]);
  });
});

it("running low: soon empty, marked, or worth an order", () => {
  const p = (x: Partial<BuyProduct>) => ({ low: false, suggested: 0, days_left: null, ...x }) as BuyProduct;
  expect([p({}), p({ days_left: 7 }), p({ days_left: 6.9 }), p({ low: true }), p({ suggested: 1 })].map(runningLow)).toEqual([false, false, true, true, true]);
});

it("adds up cartons and money, and ignores a product that is gone", () => {
  expect(buyTotal([{ id: 1, price: 480 }, { id: 2, price: 960 }], { 1: 3, 2: 1, 9: 5 })).toEqual({ cartons: 4, money: 2400 });
  expect(buyTotal([], {})).toEqual({ cartons: 0, money: 0 });
});

it("the company approves all, a part or none, never more than asked", () => {
  const l = [{ product_id: 1, cartons: 4 }, { product_id: 2, cartons: 2 }];
  expect(approval(l, {})).toEqual({ lines: l, less: false });
  expect(approval(l, { 1: "3" })).toEqual({ lines: [{ product_id: 1, cartons: 3 }, l[1]], less: true });
  expect(approval(l, { 1: "0", 2: "0" })?.less).toBe(true);
  for (const bad of ["5", "", "-1", "1.5", "x"]) expect(approval(l, { 1: bad })).toBeNull();
});
