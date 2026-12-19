import { describe, expect, it } from "vitest";
import { monthBounds, toMonthInput } from "./srTargets";

describe("toMonthInput", () => {
  it("normalises YYYY-MM-DD and YYYY-MM to YYYY-MM", () => {
    expect(toMonthInput("2026-12-01")).toBe("2026-12");
    expect(toMonthInput("2026-12")).toBe("2026-12");
  });
});

describe("monthBounds", () => {
  it("returns first and last day of a month, including leap years", () => {
    expect(monthBounds("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthBounds("2024-02")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(monthBounds("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
});
