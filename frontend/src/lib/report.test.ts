import { expect, it } from "vitest";
import { cellText, countRule, filterSummary, isNumeric, reportPath, visitRule } from "./report";

it("leaves empty filters out of the address and encodes the rest", () => {
  expect(reportPath("/reports/alerts", { q: "  ", group: "overall" })).toBe("/reports/alerts?group=overall");
  expect(reportPath("/r", { date_from: "2026-12-01", date_to: "2026-12-20", q: " মা & co ", group: "area" }, "csv")).toBe(
    `/r?date_from=2026-12-01&date_to=2026-12-20&q=${encodeURIComponent("মা")}+%26+co&group=area&format=csv`);
});

it("writes each kind of cell, and a dash for a missing value", () => {
  expect(cellText("number", 1234567)).toBe("12,34,567");
  expect(cellText("number", 0)).toBe("0");
  expect(cellText("money", 5000)).toBe("৳5,000");
  expect(cellText("pct", 12.34)).toBe("12.3%");
  expect(cellText("date", "2026-12-20")).toContain("20 Dec 2026");
  expect(cellText("text", "Hasan")).toBe("Hasan");
  for (const kind of ["number", "money", "text", "date"] as const) expect(cellText(kind, null)).toBe("–");
  expect(isNumeric({ key: "a", label: "A", kind: "money" })).toBe(true);
  expect(isNumeric({ key: "a", label: "A", kind: "date" })).toBe(false);
});

const f = { q: "", group: "overall" };

it("sums up the collapsed filter bar in one sentence", () => {
  expect(filterSummary(f, "2026-12-20", "2026-12-20", "Overall", "2026-12-20")).toBe("Today, all rows");
  expect(filterSummary(f, "2026-12-14", "2026-12-20", "Overall", "2026-12-20")).toBe("14 Dec to 20 Dec, all rows");
  expect(filterSummary(f, "2026-12-19", "2026-12-19", "Overall", "2026-12-20")).toBe("19 Dec, all rows");
  expect(filterSummary({ q: "  Hasan ", group: "person" }, "2026-12-20", "2026-12-20", "Person (SR)", "2026-12-20")).toBe("Today, matching “Hasan”, by Person (SR)");
  expect(filterSummary(f, undefined, undefined, "Overall", "2026-12-20")).toBe("Default dates, all rows");
});

it("flags a count above zero as a problem and zero as fine, and shows a dash for no value", () => {
  const late = countRule("late", "Late", "On time");
  expect(late({ late: 2, source_tag: "real" })).toEqual({ status: "problem", label: "Late" });
  expect(late({ late: 0, source_tag: "real" })).toEqual({ status: "good", label: "On time" });
  expect(late({ late: null, source_tag: "real" })).toBeNull();
  expect(late({ late: "", source_tag: "real" })).toBeNull();

  const breach = countRule("breaches", "Left the market", "Stayed inside");
  expect(breach({ breaches: 1, source_tag: "real" })).toEqual({ status: "problem", label: "Left the market" });
  expect(breach({ breaches: 0, source_tag: "real" })).toEqual({ status: "good", label: "Stayed inside" });
});

it("rates average visit minutes at the configured edges: the limits themselves are fine", () => {
  const rule = visitRule({ planned_visit_min: 15, visit_tolerance_min: 5 }); // alerts below 10 and above 20
  const at = (minutes: number | null) => rule({ minutes, source_tag: "real" });
  expect(at(9.9)).toEqual({ status: "problem", label: "Short visit" });
  expect(at(10)).toEqual({ status: "good", label: "Normal length" });
  expect(at(20)).toEqual({ status: "good", label: "Normal length" });
  expect(at(20.1)).toEqual({ status: "problem", label: "Long visit" });
  expect(at(null)).toBeNull();
  expect(visitRule(undefined)({ minutes: 3, source_tag: "real" })).toBeNull(); // limits not loaded: say nothing
});
