import { describe, expect, it } from "vitest";
import {
  buildConsumptionChartData,
  buildFactoryReportUrl,
  buildWastageChartData,
  dayWastage,
  trendDirection,
  trendMeta,
  wastageStatus,
  wastageVerdict,
  type ConsumptionRow,
  type MaterialTotal,
  type WastageRow,
} from "./wastage";

describe("dayWastage", () => {
  it("computes SRS examples and threshold boundary", () => {
    expect(dayWastage(100, 70, 15)).toEqual({
      inputKg: 100,
      outputKg: 70,
      wastageKg: 30,
      wastagePct: 30,
      highWastage: true,
      dataError: false,
    });
    expect(dayWastage(200, 180, 15)).toEqual({
      inputKg: 200,
      outputKg: 180,
      wastageKg: 20,
      wastagePct: 10,
      highWastage: false,
      dataError: false,
    });
    expect(dayWastage(100, 85, 15).highWastage).toBe(false);
    expect(dayWastage(1000, 849, 15).highWastage).toBe(true);
  });

  it("handles zero input without division by zero and flags output > input as data error", () => {
    expect(dayWastage(0, 0, 15)).toEqual({
      inputKg: 0,
      outputKg: 0,
      wastageKg: 0,
      wastagePct: null,
      highWastage: false,
      dataError: false,
    });
    expect(dayWastage(100, 120, 15)).toEqual({
      inputKg: 100,
      outputKg: 120,
      wastageKg: null,
      wastagePct: null,
      highWastage: false,
      dataError: true,
    });
    expect(dayWastage(0, 5, 15)).toEqual({
      inputKg: 0,
      outputKg: 5,
      wastageKg: null,
      wastagePct: null,
      highWastage: false,
      dataError: true,
    });
  });
});

describe("trendDirection", () => {
  it("detects rising, falling, and flat series and skips nulls", () => {
    expect(trendDirection([10, 12, 16, 20])).toBe("rising");
    expect(trendDirection([24, 19, 14, 9])).toBe("falling");
    expect(trendDirection([12, 12, 12])).toBe("flat");
    expect(trendDirection([12, 12.01, 11.99, 12])).toBe("flat");
    expect(trendDirection([])).toBe("flat");
    expect(trendDirection([15])).toBe("flat");
    expect(trendDirection([null, 15, null])).toBe("flat");
    expect(trendDirection([10, null, 18, 25])).toBe("rising");
    expect(trendDirection([25, null, 18, 10])).toBe("falling");
  });
});

describe("trendMeta and wastageStatus", () => {
  it("returns distinct labels and classes for each trend and row status", () => {
    expect(trendMeta("rising").label).toBe("Rising");
    expect(trendMeta("falling").label).toBe("Falling");
    expect(trendMeta("flat").label).toBe("Flat");

    expect(wastageStatus({ high_wastage: false, data_error: true }).kind).toBe("data_error");
    expect(wastageStatus({ high_wastage: true, data_error: false }).kind).toBe("high_wastage");
    expect(wastageStatus({ high_wastage: false, data_error: false }).kind).toBe("ok");
  });
});

describe("buildFactoryReportUrl", () => {
  it("builds URLs omitting empty parameters", () => {
    expect(buildFactoryReportUrl("/factory/production/wastage", {})).toBe("/factory/production/wastage");
    expect(
      buildFactoryReportUrl("/factory/production/consumption", {
        dateFrom: "2026-12-01",
        dateTo: "2026-12-14",
        q: "  palm ",
        format: "csv",
      }),
    ).toBe("/factory/production/consumption?date_from=2026-12-01&date_to=2026-12-14&q=palm&format=csv");
  });
});

describe("chart builders", () => {
  it("groups consumption by day and rolls overflow materials into Other", () => {
    const byMaterial: MaterialTotal[] = Array.from({ length: 6 }, (_, i) => ({
      raw_material_id: i + 1,
      code: `RM-0${i + 1}`,
      name: `Material ${i + 1}`,
      unit: "kg",
      total_kg: (6 - i) * 10,
      days: 1,
      source_tag: "real",
    }));
    const rows: ConsumptionRow[] = [
      ...byMaterial.map((m) => ({
        day: "2026-12-18",
        raw_material_id: m.raw_material_id,
        code: m.code,
        name: m.name,
        unit: "kg",
        kg: m.total_kg,
        source_tag: "real",
      })),
      { day: "2026-12-19", raw_material_id: 1, code: "RM-01", name: "Material 1", unit: "kg", kg: 25, source_tag: "real" },
    ];
    const chart = buildConsumptionChartData(rows, byMaterial, 3, "#123456");
    expect(chart.series.map((s) => s.name)).toEqual(["Material 1", "Material 2", "Material 3", "Other"]);
    expect(chart.data).toHaveLength(2);
    expect(chart.data[0].day).toBe("2026-12-18");
    expect(chart.data[0].other).toBe(60); // 30 + 20 + 10
    expect(chart.series.find((s) => s.key === "other")?.color).toBe("#123456");
    expect(chart.data[1].m_1).toBe(25);

    expect(buildConsumptionChartData([], [], 5, "#123456")).toEqual({ series: [], data: [] });
  });

  it("maps wastage rows for Recharts trend line without negative values on data errors", () => {
    const rows: WastageRow[] = [
      { day: "2026-12-18", input_kg: 100, output_kg: 70, wastage_kg: 30, wastage_pct: 30, high_wastage: true, data_error: false, manpower: 18, note: null, source_tag: "real" },
      { day: "2026-12-19", input_kg: 100, output_kg: 120, wastage_kg: null, wastage_pct: null, high_wastage: false, data_error: true, manpower: 18, note: null, source_tag: "real" },
    ];
    const data = buildWastageChartData(rows);
    expect(data).toHaveLength(2);
    expect(data[0].wastage_pct).toBe(30);
    expect(data[0].high_wastage).toBe(true);
    expect(data[1].wastage_pct).toBeNull();
    expect(data[1].data_error).toBe(true);
  });
});

describe("wastageVerdict", () => {
  it("is on the limit at the threshold, a problem just above, good just below", () => {
    expect(wastageVerdict(100, 85, 15)).toMatchObject({ status: "good", word: "Within limit", pct: 15 });
    expect(wastageVerdict(1000, 849, 15)).toMatchObject({ status: "problem", word: "High wastage" });
    expect(wastageVerdict(1000, 851, 15)).toMatchObject({ status: "good" });
  });

  it("states the figure and the limit from the API in a sentence", () => {
    expect(wastageVerdict(961.2, 760.8, 15).sentence).toBe("Wastage is 20.9%, above the 15% limit.");
    expect(wastageVerdict(100, 90, 12.5).sentence).toBe("Wastage is 10%, within the 12.5% limit.");
  });

  it("uses the threshold it is given, never a typed one", () => {
    expect(wastageVerdict(100, 80, 25).status).toBe("good");
    expect(wastageVerdict(100, 80, 10).status).toBe("problem");
  });

  it("gives no status for nothing entered or no limit loaded yet", () => {
    expect(wastageVerdict(0, 0, 15)).toMatchObject({ status: null, word: null, pct: null });
    expect(wastageVerdict(100, 80, null)).toMatchObject({ status: null, word: null, pct: 20 });
    expect(wastageVerdict(100, 80, undefined).sentence).toBe("Wastage is 20%.");
  });

  it("asks to check the entries when output is larger than input", () => {
    const v = wastageVerdict(100, 120, 15);
    expect(v).toMatchObject({ status: "watch", word: "Check entries", pct: null });
    expect(v.sentence).toBe("Finished goods weigh more than the raw materials. Check the kilograms.");
    expect(wastageVerdict(0, 5, 15).status).toBe("watch");
  });

  it("treats all output as 100% wastage of nothing made", () => {
    expect(wastageVerdict(100, 0, 15)).toMatchObject({ status: "problem", pct: 100 });
  });

  it("flags negative input or output as an entry check instead of a bogus percentage", () => {
    expect(dayWastage(-5, -10, 15)).toMatchObject({ dataError: true, wastagePct: null, highWastage: false });
    expect(dayWastage(100, -10, 15)).toMatchObject({ dataError: true, wastagePct: null, highWastage: false });
    expect(wastageVerdict(-5, -10, 15)).toMatchObject({
      status: "watch",
      word: "Check entries",
      pct: null,
      sentence: "Kilograms cannot be negative. Check the entries.",
    });
  });
});
