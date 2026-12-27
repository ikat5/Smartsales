import { expect, it } from "vitest";
import { cartOver, countedLines, newsPage, newsText, overLimit, paidProblem, percent, refillNow, type Arrival, type Refill } from "./trading";

it("needs an amount, and a transaction number unless it was cash", () => {
  expect(paidProblem({ amount: "", method: "cash", reference: "" })).toBe("errInvalidAmount");
  expect(paidProblem({ amount: "0", method: "cash", reference: "" })).toBe("errInvalidAmount");
  expect(paidProblem({ amount: "abc", method: "cash", reference: "" })).toBe("errInvalidAmount");
  expect(paidProblem({ amount: "50", method: "bkash", reference: " " })).toBe("msgNeedRef");
  expect(paidProblem({ amount: "৫০", method: "bkash", reference: "TX" })).toBeNull();
  expect(paidProblem({ amount: "50", method: "cash", reference: "" })).toBeNull();
});

it("wants every product counted and sees a difference", () => {
  const a: Arrival = { day: "2026-12-28", lines: [{ product_id: 1, name: "A", cartons: 2, sent: 24 }, { product_id: 2, name: "B", cartons: 1, sent: null }] };
  expect(countedLines(a, { 1: "24" })).toBeNull();
  expect(countedLines(a, { 1: "24", 2: "5" })).toEqual({ lines: [{ product_id: 1, qty: 24, damaged: 0 }, { product_id: 2, qty: 5, damaged: 0 }], differs: false });
  expect(countedLines(a, { 1: "24", 2: "5" }, { 1: "২" })).toMatchObject({ lines: [{ damaged: 2 }, { damaged: 0 }], differs: true });
  expect(countedLines(a, { 1: "0", 2: "0" })?.differs).toBe(true);
});

it("warns above the limit only", () => {
  expect(overLimit(null, 900, 0, 100)).toBe(0);
  expect(overLimit(1000, 900, 0, 100)).toBe(0);
  expect(overLimit(1000, 900, 50, 100.5)).toBe(50.5);
  expect(overLimit(0, null, 0, 1)).toBe(1);
  expect(cartOver(10, -5, 0, { 1: { qty: 2, refused: false } }, [{ id: 1, name: "A", price: 10, case_size: null }])).toBe(5);
});

it("shows suggestions that are due, and names news", () => {
  const p = { product_id: 1, name: "A", qty: 1, times: 3, gap_days: 7, since_days: 7 };
  expect(refillNow({ needed: 3, products: [{ ...p, state: "due" }, { ...p, state: "later" }, { ...p, state: "stopped" }] } as Refill)).toHaveLength(2);
  expect(newsText("order_placed", "en")).toBe("The dealer accepted the order");
  expect(newsText("some_new_kind", "bn")).toBe("some new kind");
  expect([newsPage("shop", "order_placed"), newsPage("shop", "payment_accepted"), newsPage("dealer", "shop_payment"), newsPage("dealer", "shop_cancelled"), newsPage("sr", "plan"), newsPage("x", "y")])
    .toEqual(["/shop/orders", "/shop/account", "/dealer/messages", "/dealer/orders", "/sr/shops", "/"]);
  expect([percent(5, 0, "en"), percent(1, 3, "en"), percent(3, 2, "bn")]).toEqual(["–", "33%", "১৫০%"]);
});
