import { describe, expect, it } from "vitest";
import { deltaSentence, howOften, plural, stamp } from "./format";

describe("deltaSentence", () => {
  it("says more, in whole percent", () => expect(deltaSentence(112, 100)).toEqual({ text: "12% more than last week", dir: "up" }));
  it("says less, in whole percent", () => expect(deltaSentence(88, 100)).toEqual({ text: "12% less than last week", dir: "down" }));
  it("rounds halves away from zero both ways", () => {
    expect(deltaSentence(111.5, 100)?.text).toBe("12% more than last week");
    expect(deltaSentence(88.5, 100)?.text).toBe("12% less than last week");
  });
  it("says the same when nothing changed", () => expect(deltaSentence(100, 100)).toEqual({ text: "Same as last week", dir: "same" }));
  it("says about the same when the change rounds to 0%", () => expect(deltaSentence(100.3, 100)).toEqual({ text: "About the same as last week", dir: "same" }));
  it("uses words, not a percentage, when the baseline is zero", () => {
    expect(deltaSentence(5, 0)).toEqual({ text: "Up from none last week", dir: "up" });
    expect(deltaSentence(0, 0)).toEqual({ text: "Same as last week", dir: "same" });
  });
  it("gives nothing to compare when a value is missing", () => {
    expect(deltaSentence(5, null)).toBeNull();
    expect(deltaSentence(null, 5)).toBeNull();
    expect(deltaSentence(5, Number.NaN)).toBeNull();
  });
  it("takes another period", () => expect(deltaSentence(50, 100, "yesterday")?.text).toBe("50% less than yesterday"));
});

describe("plural", () => {
  it("counts one", () => expect(plural(1, "shop", "shops")).toBe("1 shop"));
  it("counts zero", () => expect(plural(0, "shop", "shops")).toBe("0 shops"));
  it("counts many", () => expect(plural(3, "shop", "shops")).toBe("3 shops"));
  it("groups thousands the Indian way", () => expect(plural(150000, "shop", "shops")).toBe("1,50,000 shops"));
});

describe("howOften", () => {
  it("says at any time for 0, no limit", () => expect(howOften(0)).toBe("at any time"));
  it("says once a day for 1", () => expect(howOften(1)).toBe("once a day"));
  it("counts the days above 1", () => expect(howOften(7)).toBe("once every 7 days"));
});

it("writes the month in the language of the page", () => {
  expect(stamp("2026-12-28T08:30:00", "bn")).toBe("28 ডিসেম্বর 2026, 08:30");
  expect(stamp("2026-12-28T08:30:00")).toBe("28 Dec 2026, 08:30");
  expect(stamp(null, "bn")).toBe("");
});
