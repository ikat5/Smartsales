import { describe, expect, it } from "vitest";
import type { ReportData } from "./report";
import { periodLabel, rangeDates, seriesOf, shopSalesPath, total, velocitySeries } from "./velocity";

const rep = (rows: object[]) => ({ date_from: "", date_to: "", group: "overall", columns: [], rows: rows.map((r) => ({ source_tag: "x", ...r })) }) as ReportData;

describe("rangeDates", () => {
  it("7 days", () => expect(rangeDates("2026-12-21", 7)).toEqual({ from: "2026-12-15", to: "2026-12-21", prevFrom: "2026-12-08", prevTo: "2026-12-14" }));
  it("30 days across a month boundary", () => expect(rangeDates("2026-12-21", 30)).toEqual({ from: "2026-11-22", to: "2026-12-21", prevFrom: "2026-10-23", prevTo: "2026-11-21" }));
  it("90 days across a year boundary", () => expect(rangeDates("2026-02-10", 90)).toEqual({ from: "2025-11-13", to: "2026-02-10", prevFrom: "2025-08-15", prevTo: "2025-11-12" }));
});

describe("velocitySeries", () => {
  it("is 7 zero points for no report", () => {
    const s = velocitySeries(undefined, "2026-12-15", "2026-12-21");
    expect(s).toHaveLength(7);
    expect(total(s)).toBe(0);
  });
  it("places rows on their days, coerces strings, zeroes junk, ignores outside rows, sums duplicates", () => {
    const s = velocitySeries(rep([{ day: "2026-12-16", sales: 100 }, { day: "2026-12-19", sales: "1500.50" }, { day: "2026-12-19", sales: 10 }, { day: "2026-12-17", sales: "abc" }, { day: "2026-11-01", sales: 9 }]), "2026-12-15", "2026-12-21");
    expect(s.map((p) => p.sales)).toEqual([0, 100, 0, 0, 1510.5, 0, 0]);
  });
});

it("total of nothing is 0", () => expect(total([])).toBe(0));
it("seriesOf reads another column", () => expect(seriesOf(rep([{ day: "2026-12-15", sales: 1, cash_in: 7 }]), "2026-12-15", "2026-12-15", "cash_in")).toEqual([{ day: "2026-12-15", sales: 7 }]));
it("names the period by its last day unless that is today", () => {
  expect(periodLabel(30, "2026-12-21", "2026-12-21")).toBe("Last 30 days");
  expect(periodLabel(30, "2026-12-13", "2026-12-21")).toBe("30 days to 13 Dec");
});
it("asks for twice the period, for the comparison", () => expect(shopSalesPath(7)).toBe("/company/shop-sales?days=14"));
