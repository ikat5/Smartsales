import { expect, it } from "vitest";
import { countGiven, giveLines } from "./morning";

it("gives the suggestion with the dealer's changes and leaves out zeros", () => {
  const l = [{ product_id: 1, suggested: 5 }, { product_id: 2, suggested: 0 }, { product_id: 3, suggested: 4 }];
  expect(giveLines(l, {})).toEqual([{ product_id: 1, qty: 5 }, { product_id: 3, qty: 4 }]);
  expect(giveLines(l, { 1: 0, 2: 7, 9: 1 })).toEqual([{ product_id: 2, qty: 7 }, { product_id: 3, qty: 4 }, { product_id: 9, qty: 1 }]);
  expect(giveLines([], {})).toEqual([]);
});

it("a count is all that was given until the salesman changes it", () => {
  const g = { lines: [{ product_id: 1, name: "A", qty: 5, counted: null }, { product_id: 2, name: "B", qty: 2, counted: null }] };
  expect(countGiven(g, {})).toEqual({ lines: [{ product_id: 1, qty: 5 }, { product_id: 2, qty: 2 }], differs: false });
  expect(countGiven(g, { 2: 0 })).toEqual({ lines: [{ product_id: 1, qty: 5 }, { product_id: 2, qty: 0 }], differs: true });
  expect(countGiven(g, { 1: 5 }).differs).toBe(false);
});
