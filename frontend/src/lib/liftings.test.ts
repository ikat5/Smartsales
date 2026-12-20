import { describe, expect, it } from "vitest";
import { amountOf, entryOf, payload, priceOf, totalOf, type Entry, type LiftingRow } from "./liftings";

const row = (o: Partial<LiftingRow> = {}): LiftingRow => ({ product_id: 1, sku: "P1", name: "Soap", case_size: 24, ptr: 10.5, cartons: null, amount: null, ...o });
const noPrice = row({ product_id: 2, name: "Gift", case_size: null, ptr: null });

describe("amount rule", () => {
  it("is cartons x pieces per carton x trade price, to the paisa", () => {
    expect(priceOf(row(), 3)).toBe(756);
    expect(priceOf(row({ case_size: 7, ptr: 3.333 }), 1)).toBe(23.33);
    expect(priceOf(noPrice, 3)).toBeNull();
  });
  it("keeps an edited amount and needs one when there is no price", () => {
    expect(amountOf(row(), { cartons: "3", amount: null })).toBe(756);
    expect(amountOf(row(), { cartons: "3", amount: "700" })).toBe(700);
    expect(amountOf(noPrice, { cartons: "3", amount: null })).toBeNull();
    expect(amountOf(row(), { cartons: "", amount: null })).toBeNull();
  });
});

describe("saved lines", () => {
  it("shows a saved amount as edited only when it differs from the price", () => {
    expect(entryOf(row({ cartons: 3, amount: 756 }))).toEqual({ cartons: "3", amount: null });
    expect(entryOf(row({ cartons: 3, amount: 700 }))).toEqual({ cartons: "3", amount: "700" });
    expect(entryOf(row())).toEqual({ cartons: "", amount: null });
  });
});

describe("payload", () => {
  const rows = [row(), noPrice];
  const e = (o: Record<number, Entry>) => o;
  it("skips empty rows and sends an amount only when edited", () => {
    expect(payload(rows, e({ 1: { cartons: "3", amount: null }, 2: { cartons: "", amount: null } }))).toEqual({ lines: [{ product_id: 1, cartons: 3 }] });
    expect(payload(rows, e({ 1: { cartons: "3", amount: "700" }, 2: { cartons: "1", amount: "50" } }))).toEqual({
      lines: [{ product_id: 1, cartons: 3, amount: 700 }, { product_id: 2, cartons: 1, amount: 50 }] });
  });
  it("names the product to fix", () => {
    expect(payload(rows, e({ 1: { cartons: "0", amount: null } }))).toEqual({ error: "Soap: cartons must be more than zero." });
    expect(payload(rows, e({ 1: { cartons: "-1", amount: null } }))).toHaveProperty("error");
    expect(payload(rows, e({ 1: { cartons: "abc", amount: null } }))).toHaveProperty("error");
    expect(payload(rows, e({ 2: { cartons: "1", amount: null } }))).toEqual({ error: "Gift: has no price, enter the amount." });
    expect(payload(rows, e({ 1: { cartons: "1", amount: "-5" } }))).toHaveProperty("error");
  });
  it("totals the amounts of rows with cartons", () => {
    expect(totalOf(rows, e({ 1: { cartons: "3", amount: null }, 2: { cartons: "1", amount: "50" } }))).toBe(806);
    expect(totalOf(rows, {})).toBe(0);
  });
});
