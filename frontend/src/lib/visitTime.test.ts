import { describe, expect, it } from "vitest";
import { alertLimits, parseVisitSettings } from "./visitTime";

describe("parseVisitSettings", () => {
  it("reads the two numbers", () => expect(parseVisitSettings(" 20", "10 ")).toEqual({ ok: true, value: { planned_visit_min: 20, visit_tolerance_min: 10 } }));
  it("allows a tolerance of 0 and a fraction", () => expect(parseVisitSettings("12.5", "0")).toMatchObject({ ok: true }));
  it.each([["0", "5"], ["-1", "5"], ["", "5"], ["abc", "5"], ["481", "5"]])("rejects planned %j", (p, t) => {
    const r = parseVisitSettings(p, t);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Planned/);
  });
  it.each([["20", "-1"], ["20", ""], ["20", "x"], ["20", "481"]])("rejects tolerance %j", (p, t) => {
    const r = parseVisitSettings(p, t);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Tolerance/);
  });
});

describe("alertLimits", () => {
  it("is planned minus and plus the tolerance", () => expect(alertLimits({ planned_visit_min: 20, visit_tolerance_min: 10 })).toEqual({ shortBelow: 10, longAbove: 30 }));
  it("never goes below 0", () => expect(alertLimits({ planned_visit_min: 5, visit_tolerance_min: 10 }).shortBelow).toBe(0));
});
