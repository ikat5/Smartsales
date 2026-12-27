import { expect, it } from "vitest";
import { canReverse, change, closingProblem, matches, stockLines, type Closing, type Entry, type MyClosing } from "./dealerOps";
import { buildDeliveryPayload, initDeliveryDraft, missing, openPart, parseAmount, type DealerOrder } from "./delivery";

it("leaves empty boxes out and keeps a counted zero", () => {
  expect(stockLines({ 1: "", 2: "0", 3: "৫", 4: "x" }, "count")).toEqual([{ product_id: 2, qty: 0 }, { product_id: 3, qty: 5 }, { product_id: 4, qty: 0 }]);
  expect(stockLines({ 1: "", 2: "0", 3: "5" }, "receive")).toEqual([{ product_id: 3, qty: 5 }]);
});

it("asks for every number, and for a reason when they differ", () => {
  const book: MyClosing = { cash: 100, other: {}, stock: [{ product_id: 1, name: "P", qty: 9 }], last: null };
  expect(closingProblem(book, null, { 1: "9" }, "")).toBe("clNeedCount");
  expect(closingProblem(book, 100, {}, "")).toBe("clNeedCount");
  expect(closingProblem(book, 100, { 1: "9" }, "")).toBeNull();
  expect(closingProblem(book, 90, { 1: "9" }, "  ")).toBe("clNeedNote");
  expect(closingProblem(book, 100, { 1: "0" }, "one box fell")).toBeNull();
});

it("knows a closing that matches", () => {
  const c = { cash_expected: 5, cash_counted: 5, stock: [{ product_id: 1, name: "P", expected: 2, counted: 2 }] } as Closing;
  expect([matches(c), matches({ ...c, cash_counted: 4 }), matches({ ...c, stock: [{ ...c.stock[0], counted: 1 }] })]).toEqual([true, false, false]);
});

it("takes back payments and older dues once, never a delivery", () => {
  const e = (kind: Entry["kind"], reversed = false) => canReverse({ kind, reversed } as Entry);
  expect([e("payment"), e("older_due"), e("payment", true), e("delivery"), e("reversal"), e("return")]).toEqual([true, true, false, false, false, false]);
});

const ORDER = { id: 1, order_no: "1", lines: [{ product_id: 1, qty: 10, product_name: "A" }, { product_id: 2, qty: 4, product_name: "B" }],
  trips: [{ outcome: "delivered", lines: [{ product_id: 1, delivered: 6, returned: 1 }, { product_id: 2, delivered: 4, returned: 0 }] }, { outcome: "failed", lines: [] }] } as unknown as DealerOrder;

it("offers only the pieces that are still to bring", () => {
  expect(openPart(ORDER).lines.map((l) => [l.product_id, l.qty])).toEqual([[1, 3]]);
  expect(openPart({ ...ORDER, trips: undefined }).lines.map((l) => l.qty)).toEqual([10, 4]);
});

it("sends a next day only while pieces are missing, and the way of payment only with money", () => {
  const o = openPart(ORDER), full = { ...initDeliveryDraft(o), next_day: "2027-03-05", method: "bkash" as const };
  const part = { ...full, collected_amount: "50", lines: { 1: { ...full.lines[1], delivered_qty: 1 } } };
  expect([missing(o, full), missing(o, part)]).toEqual([0, 2]);
  expect(buildDeliveryPayload(o, full)).not.toHaveProperty("next_day");
  expect(buildDeliveryPayload(o, full)).not.toHaveProperty("method");
  expect(buildDeliveryPayload(o, part)).toMatchObject({ next_day: "2027-03-05", method: "bkash" });
});

it("reads money typed with Bengali digits", () => expect([parseAmount("৫০.৫"), parseAmount("৫ টাকা")]).toEqual([50.5, "invalid"]));

it("signs the change of the due", () => {
  const e = (kind: Entry["kind"], debit: number, credit: number | null) => change({ kind, debit, credit } as Entry);
  expect([e("delivery", 300, 100), e("delivery", 300, null), e("payment", 0, 50), e("older_due", 20, 0), e("reversal", 0, -50)]).toEqual([300, 300, -50, 20, 50]);
});
