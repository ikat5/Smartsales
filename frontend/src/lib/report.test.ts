import { expect, it } from "vitest";
import { cellText, isNumeric, reportPath } from "./report";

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
