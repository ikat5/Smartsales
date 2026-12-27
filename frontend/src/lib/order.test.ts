import { describe, expect, it } from "vitest";
import { bn, en } from "./i18n";
import { RETURN_REASONS, cartCounts, cartTotal, digits, filterProducts, money, orderMessage, parseQty, returnProblem, reviewLines, setQty, shopStatusKey, stepQty, toPayload, toggleRefused, type OrderReply, type Product } from "./order";

const P: Product[] = [
  { id: 1, name: "Biscuit", price: 10.5, case_size: 12 },
  { id: 2, name: "Chips", price: 25, case_size: 24 },
  { id: 3, name: "Juice", price: 8, case_size: 24 },
];

describe("parseQty", () => {
  it.each([["12", 12], ["", 0], ["abc", 0], ["-3", 0], ["2.7", 0], ["০৫", 5], ["১২", 12], ["১২a", 0], [" 7 ", 7], ["99999999", 100000]])("reads %j as %i", (text, n) => {
    expect(parseQty(text)).toBe(n);
  });
});

describe("cart", () => {
  it("adds, changes and removes a line when the quantity goes to 0", () => {
    let c = setQty({}, 1, 5);
    expect(c).toEqual({ 1: { qty: 5, refused: false } });
    c = setQty(c, 1, 8);
    expect(c[1].qty).toBe(8);
    expect(setQty(c, 1, 0)).toEqual({});
  });
  it("totals pieces x price of the kept lines only, and does not change the cart it was given", () => {
    const c = toggleRefused(setQty(setQty(setQty({}, 1, 10), 2, 4), 3, 6), 2);
    expect(cartTotal(c, P)).toBe(10 * 10.5 + 6 * 8);
    expect(cartTotal({}, P)).toBe(0);
    expect(c[2].refused).toBe(true);
    expect(toggleRefused(c, 2)[2].refused).toBe(false);
    expect(c[2].refused).toBe(true);
  });
  it("ignores a line whose product is not on the list when totalling", () => {
    expect(cartTotal({ 99: { qty: 5, refused: false } }, P)).toBe(0);
  });
  it("counts kept and refused lines", () => {
    const c = toggleRefused(setQty(setQty({}, 1, 1), 2, 1), 2);
    expect(cartCounts(c)).toEqual({ kept: 1, refused: 1 });
  });
  it("makes the payload the API wants and nothing else (no price, no day)", () => {
    const c = toggleRefused(setQty(setQty({}, 1, 3), 2, 2), 2);
    expect(toPayload(c)).toEqual({ lines: [{ product_id: 1, qty: 3, refused: false }, { product_id: 2, qty: 2, refused: true }], cancel: false });
    expect(toPayload(c, true).cancel).toBe(true);
    expect(toPayload({})).toEqual({ lines: [], cancel: false });
  });
  it("toggling a product that is not in the cart does nothing", () => {
    expect(toggleRefused({}, 5)).toEqual({});
  });
});

describe("filterProducts", () => {
  it("matches any part of the name, ignoring case and spaces around", () => {
    expect(filterProducts(P, " CHI ").map((p) => p.id)).toEqual([2]);
    expect(filterProducts(P, "").length).toBe(3);
    expect(filterProducts(P, "zzz")).toEqual([]);
  });
});

describe("returnProblem", () => {
  const ok = { product_id: 1, qty: 2, reason: "damaged" };
  it("accepts a complete return", () => expect(returnProblem(ok)).toBeNull());
  it.each([[{ ...ok, product_id: 0 }], [{ ...ok, qty: 0 }], [{ ...ok, reason: "" }], [{ ...ok, reason: "because" }]])("rejects %j", (f) => {
    expect(returnProblem(f)).toBe("returnNeeds");
  });
});

describe("texts", () => {
  it("has a label in both languages for every return reason and shop status", () => {
    for (const [, key] of RETURN_REASONS) expect([bn[key], en[key]].every(Boolean)).toBe(true);
    expect(shopStatusKey(null)).toBeNull();
    for (const s of ["open", "ordered", "no_order"] as const) expect(shopStatusKey(s)).toBeTruthy();
  });
  const placed: OrderReply = { visit_id: 1, minutes: 17.5, failed: 1, failed_today: 3, order: { id: 9, order_no: "261220-9", status: "requested", delivery_day: "2026-12-21", total: 153, lines: 2 } };
  it("says what happened after submit, with the visit time and the failed count", () => {
    const m = orderMessage(placed, "en");
    expect(m).toContain("261220-9");
    expect(m).toContain("17.5");
    expect(m).toContain("3");
    expect(orderMessage({ ...placed, failed: 0, failed_today: 0 }, "en")).not.toContain("refused");
  });
  it("has messages for a cancelled order and for no order, in Bangla too", () => {
    expect(orderMessage({ ...placed, order: { ...placed.order!, status: "cancelled" } }, "en")).toContain("cancelled");
    expect(orderMessage({ ...placed, order: null, minutes: null, failed: 0 }, "en")).toContain("without an order");
    expect(orderMessage({ ...placed, order: null, minutes: null, failed: 0 }, "en")).not.toContain("Visit time");
    expect(orderMessage(placed, "bn")).toMatch(/[\u0980-\u09ff]/);
  });
});

describe("stepQty", () => {
  it("adds or removes one piece, never goes below 0 or above the API limit", () => {
    expect(stepQty(0, 1)).toBe(1);
    expect(stepQty(5, -1)).toBe(4);
    expect(stepQty(0, -1)).toBe(0);
    expect(stepQty(100000, 1)).toBe(100000);
  });
});

describe("money and digits", () => {
  it("prints Bengali digits with lakh grouping and the taka sign in Bangla", () => {
    expect(money(1234567, "bn")).toBe("৳\u00a0১২,৩৪,৫৬৭");
    expect(money(31.5, "bn")).toBe("৳\u00a0৩১.৫");
    expect(money(0, "bn")).toBe("৳\u00a0০");
  });
  it("prints Latin digits in English", () => {
    expect(money(1234567, "en")).toBe("৳\u00a012,34,567");
    expect(money(10.5, "en")).toBe("৳\u00a010.5");
  });
  it("converts digits only in Bangla", () => {
    expect(digits("09:05", "bn")).toBe("০৯:০৫");
    expect(digits("09:05", "en")).toBe("09:05");
  });
});

describe("reviewLines", () => {
  it("lists every line with its amount, refused lines carry no amount", () => {
    const c = toggleRefused(setQty(setQty({}, 1, 10), 2, 4), 2);
    expect(reviewLines(c, P)).toEqual([
      { id: 1, name: "Biscuit", qty: 10, price: 10.5, amount: 105, refused: false },
      { id: 2, name: "Chips", qty: 4, price: 25, amount: 0, refused: true },
    ]);
    expect(reviewLines({}, P)).toEqual([]);
  });
});
