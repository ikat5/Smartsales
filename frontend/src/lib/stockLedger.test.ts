import { describe, expect, it } from "vitest";
import {
  filterDailyByProduct,
  formatCartons,
  formatDaysOfCover,
  formatDeliveryRate,
  formatHoldingCost,
  ledgerCsvFilename,
  ledgerPath,
  ledgerSummaryText,
  validateAdjustmentForm,
  type LedgerDailyRow,
} from "./stockLedger";

describe("ledgerPath", () => {
  it("omits blank filters and builds query string cleanly", () => {
    expect(ledgerPath({})).toBe("/factory/stock/ledger");
    expect(ledgerPath({ date_from: "2026-12-14", date_to: "2026-12-20", q: "  soap " })).toBe(
      "/factory/stock/ledger?date_from=2026-12-14&date_to=2026-12-20&q=soap",
    );
    expect(ledgerPath({ date_from: "2026-12-14", format: "csv" })).toBe(
      "/factory/stock/ledger?date_from=2026-12-14&format=csv",
    );
  });
});

describe("ledgerCsvFilename", () => {
  it("uses date range when available and falls back safely", () => {
    expect(ledgerCsvFilename("2026-12-14", "2026-12-20")).toBe("company-stock_2026-12-14_2026-12-20.csv");
    expect(ledgerCsvFilename()).toBe("company-stock.csv");
  });
});

describe("formatCartons & formatDeliveryRate", () => {
  it("formats numbers and handles null/undefined without NaN", () => {
    expect(formatCartons(100)).toBe("100");
    expect(formatCartons(0.5)).toBe("0.5");
    expect(formatCartons(null)).toBe("–");
    expect(formatDeliveryRate(50)).toBe("50%");
    expect(formatDeliveryRate(64.3)).toBe("64.3%");
    expect(formatDeliveryRate(null)).toBe("–");
  });
});

describe("formatDaysOfCover & formatHoldingCost", () => {
  it("formats days of cover, no_recent_lifting, and missing values safely", () => {
    expect(formatDaysOfCover(3.5, "at_risk")).toBe("3.5 d");
    expect(formatDaysOfCover(12, "ok")).toBe("12.0 d");
    expect(formatDaysOfCover(null, "no_recent_lifting")).toBe("No recent lifting");
    expect(formatDaysOfCover(0, "no_recent_lifting")).toBe("No recent lifting");
    expect(formatDaysOfCover(null)).toBe("–");
    expect(formatDaysOfCover(undefined)).toBe("–");
    expect(formatDaysOfCover(Number.NaN)).toBe("–");
  });

  it("formats monthly holding cost in BDT and handles null", () => {
    expect(formatHoldingCost(4700)).toBe("৳4,700");
    expect(formatHoldingCost(0)).toBe("৳0");
    expect(formatHoldingCost(null)).toBe("–");
    expect(formatHoldingCost(undefined)).toBe("–");
  });
});

describe("ledgerSummaryText", () => {
  it("describes SRS 6.3 delivery rate and closing stock", () => {
    const text = ledgerSummaryText({
      opening: 20,
      produced: 100,
      delivered: 50,
      damaged: 5,
      returned: 0,
      closing: 65,
      delivery_rate_pct: 50,
    });
    expect(text).toContain("100");
    expect(text).toContain("50");
    expect(text).toContain("50%");
    expect(text).toContain("65");
  });

  it("handles zero production without a rate", () => {
    const text = ledgerSummaryText({
      opening: 10,
      produced: 0,
      delivered: 4,
      damaged: 0,
      returned: 0,
      closing: 6,
      delivery_rate_pct: null,
    });
    expect(text).toContain("No production recorded");
    expect(text).toContain("6");
  });

  it("mentions run-out risk count when products are at risk", () => {
    const one = ledgerSummaryText({
      opening: 20,
      produced: 100,
      delivered: 50,
      damaged: 0,
      returned: 0,
      closing: 70,
      delivery_rate_pct: 50,
      at_risk_count: 1,
    });
    expect(one).toContain("1 product at run-out risk.");
    const two = ledgerSummaryText({
      opening: 20,
      produced: 0,
      delivered: 10,
      damaged: 0,
      returned: 0,
      closing: 10,
      delivery_rate_pct: null,
      at_risk_count: 2,
    });
    expect(two).toContain("2 products at run-out risk.");
  });
});

describe("validateAdjustmentForm", () => {
  it("rejects missing date, missing product, bad kind, and negative or non-numeric cartons", () => {
    expect(validateAdjustmentForm({ day: "", product_id: 1, kind: "damaged", cartons: "5" })).toMatch(/date/i);
    expect(validateAdjustmentForm({ day: "2026-12-20", product_id: 0, kind: "damaged", cartons: "5" })).toMatch(/product/i);
    expect(validateAdjustmentForm({ day: "2026-12-20", product_id: 1, kind: "lost", cartons: "5" })).toMatch(/type/i);
    expect(validateAdjustmentForm({ day: "2026-12-20", product_id: 1, kind: "damaged", cartons: "" })).toMatch(/cartons/i);
    expect(validateAdjustmentForm({ day: "2026-12-20", product_id: 1, kind: "damaged", cartons: "-2" })).toMatch(/cartons/i);
    expect(validateAdjustmentForm({ day: "2026-12-20", product_id: 1, kind: "damaged", cartons: "abc" })).toMatch(/cartons/i);
    expect(validateAdjustmentForm({ day: "2026-12-20", product_id: 1, kind: "opening", cartons: "0" })).toBeNull();
    expect(validateAdjustmentForm({ day: "2026-12-20", product_id: 1, kind: "count", cartons: "12.5" })).toBeNull();
  });
});

describe("filterDailyByProduct", () => {
  const rows: LedgerDailyRow[] = [
    { day: "2026-12-19", product_id: 1, sku: "A", product: "Soap", opening: 0, produced: 100, sold: 0, damaged: 0, returned: 0, closing: 100, count_reset: false, source_tag: "simulated" },
    { day: "2026-12-20", product_id: 2, sku: "B", product: "Oil", opening: 0, produced: 40, sold: 10, damaged: 0, returned: 0, closing: 30, count_reset: false, source_tag: "real" },
  ];

  it("returns all rows when productId is 0 and filters by productId otherwise", () => {
    expect(filterDailyByProduct(rows, 0)).toHaveLength(2);
    expect(filterDailyByProduct(rows, 1).map((r) => r.sku)).toEqual(["A"]);
  });
});
