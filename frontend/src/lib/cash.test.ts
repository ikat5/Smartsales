import { describe, expect, it } from "vitest";
import { cashLegs, cashPayload, taka } from "./cash";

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

describe("cashLegs", () => {
  it("shows money in as + In and good, out as − Out and a problem", () => {
    expect(cashLegs({ cash_in: 1200.5, cash_out: 0 }, "en")).toEqual([{ kind: "in", sign: "+", word: "In", amount: 1200.5, status: "good" }]);
    expect(cashLegs({ cash_in: 0, cash_out: 20 }, "en")).toEqual([{ kind: "out", sign: "−", word: "Out", amount: 20, status: "problem" }]);
  });
  it("gives the Bangla words for in and out", () => {
    expect(cashLegs({ cash_in: 5 }, "bn")[0].word).toBe("জমা");
    expect(cashLegs({ cash_out: 2 }, "bn")[0].word).toBe("ফেরত");
  });
  it("gives both legs for one entry, in before out", () => expect(cashLegs({ cash_in: 5, cash_out: 2 }, "en").map((l) => l.kind)).toEqual(["in", "out"]));
  it("shows nothing for zero, missing or null amounts", () => {
    expect(cashLegs({ cash_in: 0, cash_out: 0 }, "en")).toEqual([]);
    expect(cashLegs({}, "en")).toEqual([]);
    expect(cashLegs({ cash_in: null, cash_out: null }, "en")).toEqual([]);
  });
});
