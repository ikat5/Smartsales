import { describe, expect, it } from "vitest";
import { axisMin, costTrendSentence, forecastSentence, readable } from "./sentences";

describe("readable", () => {
  it("keeps two significant figures from 100 up and whole numbers below", () => {
    expect(readable(4213)).toBe(4200);
    expect(readable(3812)).toBe(3800);
    expect(readable(4687)).toBe(4700);
    expect(readable(150)).toBe(150);
    expect(readable(38.4)).toBe(38);
    expect(readable(0)).toBe(0);
    expect(readable(NaN)).toBeNaN();
    expect(readable(Infinity)).toBe(Infinity);
  });
});

describe("forecastSentence", () => {
  it("writes the figure as a sentence with its likely range", () => {
    expect(forecastSentence({ mid: 4213, low: 3812, high: 4687 })).toBe("About 4,200 units next week, most likely between 3,800 and 4,700.");
  });
  it("uses lakh grouping", () => {
    expect(forecastSentence({ mid: 123456, low: 100000, high: 150000 })).toBe("About 1,20,000 units next week, most likely between 1,00,000 and 1,50,000.");
  });
  it("shows a range only when both ends exist", () => {
    expect(forecastSentence({ mid: 4213, low: 3812 })).toBe("About 4,200 units next week.");
    expect(forecastSentence({ mid: 4213, low: null, high: 4687 })).toBe("About 4,200 units next week.");
    expect(forecastSentence({ mid: 4213 })).toBe("About 4,200 units next week.");
  });
  it("refuses to write a misleading sentence when the range does not hold the middle", () => {
    expect(forecastSentence({ mid: 4000, low: 4500, high: 5000 })).toBeNull();
    expect(forecastSentence({ mid: 4000, low: 3000, high: 3500 })).toBeNull();
    expect(forecastSentence({ mid: 4000, low: 4500 })).toBeNull();
    expect(forecastSentence({ mid: 4000, high: 3500 })).toBeNull();
    expect(forecastSentence({ mid: 4000, low: 5000, high: 3000 })).toBeNull();
  });
  it("says so for a zero forecast and drops the range", () => {
    expect(forecastSentence({ mid: 0, low: 0, high: 12 })).toBe("No units expected next week.");
  });
  it("rejects missing, non-finite, or negative figures", () => {
    expect(forecastSentence({ mid: NaN })).toBeNull();
    expect(forecastSentence({ mid: -5 })).toBeNull();
    expect(forecastSentence({ mid: 4000, low: NaN, high: 4500 })).toBeNull();
    expect(forecastSentence({ mid: 4000, low: 3500, high: Infinity })).toBeNull();
  });
  it("does not show a range that rounds to one figure", () => {
    expect(forecastSentence({ mid: 4001, low: 3999, high: 4003 })).toBe("About 4,000 units next week.");
  });
  it("takes its own unit and period, singular when it is 1", () => {
    expect(forecastSentence({ mid: 1, unit: ["carton", "cartons"], period: "this month" })).toBe("About 1 carton this month.");
  });
});

describe("costTrendSentence", () => {
  const pts = (...v: [number, number][]) => v.map(([units_day, bdt_per_unit]) => ({ units_day, bdt_per_unit }));
  it("says the cost falls as volume grows", () => {
    expect(costTrendSentence(pts([300, 41.5], [5000, 30], [35000, 22.25]))).toBe("The cost per unit falls from ৳41.5 at 300 units a day to ৳22.25 at 35,000 units a day.");
  });
  it("says it rises, or stays about the same", () => {
    expect(costTrendSentence(pts([300, 20], [900, 30]))).toContain("rises from ৳20 at 300");
    expect(costTrendSentence(pts([300, 20], [900, 20.05]))).toBe("The cost per unit stays about ৳20 from 300 to 900 units a day.");
  });
  it("needs two points", () => {
    expect(costTrendSentence([])).toBeNull();
    expect(costTrendSentence(pts([300, 20]))).toBeNull();
  });
});

describe("axisMin", () => {
  it("starts at zero for positive data and keeps negative values visible", () => {
    expect(axisMin([120, 80, 300])).toBe(0);
    expect(axisMin([120, -40, 300])).toBe(-40);
    expect(axisMin([120, NaN, -25])).toBe(-25);
    expect(axisMin([])).toBe(0);
  });
});
