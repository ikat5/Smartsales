import { expect, it } from "vitest";
import { cashPayload, taka } from "./cash";

it("builds the entry; a blank amount is zero and a blank note is left out", () => {
  expect(cashPayload("3", "2027-03-10", "150.5", "", "")).toEqual({ json: { dealer_id: 3, day: "2027-03-10", cash_in: 150.5, cash_out: 0 } });
  expect(cashPayload("3", "2027-03-10", "", " 20 ", " refund ")).toEqual({ json: { dealer_id: 3, day: "2027-03-10", cash_in: 0, cash_out: 20, note: "refund" } });
});

it("says what to fix", () => {
  expect(cashPayload("", "2027-03-10", "5", "", "")).toEqual({ error: "Pick a dealer." });
  expect(cashPayload("3", "", "5", "", "")).toEqual({ error: "Pick a date." });
  expect(cashPayload("3", "2027-03-10", "", "0", "")).toEqual({ error: "Enter cash in or cash out." });
  for (const bad of ["-1", "abc", "1.234", "1e3", "Infinity"]) expect(cashPayload("3", "2027-03-10", bad, "", "")).toHaveProperty("error");
});

it("shows taka with two decimals", () => {
  expect(taka(1200.5)).toBe("1,200.50");
  expect(taka(0)).toBe("0.00");
});
