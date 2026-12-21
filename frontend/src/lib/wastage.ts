/** Pure helpers for raw material consumption (RPT-01) and wastage reports (RPT-02). */
import { PALETTE } from "./palette";

export type TrendDirection = "rising" | "falling" | "flat";

export type ConsumptionRow = {
  day: string;
  raw_material_id: number;
  code: string | null;
  name: string;
  unit: string;
  kg: number;
  source_tag: string;
};

export type MaterialTotal = {
  raw_material_id: number;
  code: string | null;
  name: string;
  unit: string;
  total_kg: number;
  days: number;
  source_tag: string;
};

export type DailyConsumptionTotal = {
  day: string;
  total_kg: number;
  materials_count: number;
  source_tag: string;
};

export type ConsumptionReport = {
  date_from: string;
  date_to: string;
  q: string;
  rows: ConsumptionRow[];
  by_material: MaterialTotal[];
  daily_totals: DailyConsumptionTotal[];
  total_kg: number;
  materials_count: number;
  days_count: number;
  source_tag: string;
};

export type WastageRow = {
  day: string;
  input_kg: number;
  output_kg: number;
  wastage_kg: number | null;
  wastage_pct: number | null;
  high_wastage: boolean;
  data_error: boolean;
  manpower: number | null;
  note: string | null;
  source_tag: string;
};

export type WastageReport = {
  date_from: string;
  date_to: string;
  q: string;
  rows: WastageRow[];
  trend: TrendDirection;
  threshold_pct: number;
  threshold_tag: string;
  high_wastage_days: number;
  data_error_days: number;
  total_input_kg: number;
  total_output_kg: number;
  total_wastage_kg: number;
  avg_wastage_pct: number | null;
  source_tag: string;
};

export type DayWastageResult = {
  inputKg: number;
  outputKg: number;
  wastageKg: number | null;
  wastagePct: number | null;
  highWastage: boolean;
  dataError: boolean;
};

import { pct } from "./format";
import { statusFor, type Status } from "./status";

const SLOPE_EPS = 0.05;

function roundTo(v: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

/** Mirror of backend day_wastage: flags output > input as a data error and uses strictly > threshold. */
export function dayWastage(inputKg: number, outputKg: number, thresholdPct = 15): DayWastageResult {
  const inVal = roundTo(inputKg, 3);
  const outVal = roundTo(outputKg, 3);
  if (inVal < 0 || outVal < 0 || outVal > inVal) {
    return {
      inputKg: inVal,
      outputKg: outVal,
      wastageKg: null,
      wastagePct: null,
      highWastage: false,
      dataError: true,
    };
  }
  if (inVal === 0) {
    return {
      inputKg: 0,
      outputKg: 0,
      wastageKg: 0,
      wastagePct: null,
      highWastage: false,
      dataError: false,
    };
  }
  const wastageKg = roundTo(inVal - outVal, 3);
  const wastagePct = roundTo((wastageKg / inVal) * 100, 2);
  return {
    inputKg: inVal,
    outputKg: outVal,
    wastageKg,
    wastagePct,
    highWastage: wastagePct > thresholdPct,
    dataError: false,
  };
}

/** OLS slope over valid chronological wastage percentages. */
export function trendDirection(pcts: (number | null)[]): TrendDirection {
  const valid = pcts.filter((p): p is number => p != null && Number.isFinite(p));
  const n = valid.length;
  if (n < 2) return "flat";
  const xMean = (n - 1) / 2;
  const yMean = valid.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xMean;
    num += dx * (valid[i] - yMean);
    den += dx * dx;
  }
  const slope = num / den;
  if (slope > SLOPE_EPS) return "rising";
  if (slope < -SLOPE_EPS) return "falling";
  return "flat";
}

export function trendMeta(trend: TrendDirection): { label: string; description: string; badgeClass: string } {
  switch (trend) {
    case "rising":
      return {
        label: "Rising",
        description: "Wastage % is increasing over this period",
        badgeClass: "bg-rose-50 text-rose-800 ring-rose-300",
      };
    case "falling":
      return {
        label: "Falling",
        description: "Wastage % is decreasing over this period",
        badgeClass: "bg-emerald-50 text-emerald-800 ring-emerald-300",
      };
    default:
      return {
        label: "Flat",
        description: "Wastage % is steady over this period",
        badgeClass: "bg-slate-100 text-slate-700 ring-slate-300",
      };
  }
}

export function wastageStatus(row: Pick<WastageRow, "high_wastage" | "data_error">): {
  kind: "data_error" | "high_wastage" | "ok";
  label: string;
  badgeClass: string;
  rowClass: string;
} {
  if (row.data_error) {
    return {
      kind: "data_error",
      label: "Data error (output > input)",
      badgeClass: "bg-amber-100 text-amber-900 ring-amber-400",
      rowClass: "bg-amber-50/70",
    };
  }
  if (row.high_wastage) {
    return {
      kind: "high_wastage",
      label: "High wastage",
      badgeClass: "bg-rose-100 text-rose-800 ring-rose-300",
      rowClass: "bg-rose-50/70",
    };
  }
  return {
    kind: "ok",
    label: "OK",
    badgeClass: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    rowClass: "",
  };
}

export function buildFactoryReportUrl(
  endpoint: string,
  params: { dateFrom?: string; dateTo?: string; q?: string; format?: "json" | "csv" },
): string {
  const sp = new URLSearchParams();
  if (params.dateFrom) sp.set("date_from", params.dateFrom);
  if (params.dateTo) sp.set("date_to", params.dateTo);
  const q = params.q?.trim();
  if (q) sp.set("q", q);
  if (params.format) sp.set("format", params.format);
  const qs = sp.toString();
  return qs ? `${endpoint}?${qs}` : endpoint;
}

export type ConsumptionChartSeries = { key: string; name: string; color: string };
export type ConsumptionChartData = {
  series: ConsumptionChartSeries[];
  data: Record<string, string | number>[];
};

/** Pivot daily raw-material rows into stacked bar series (top N materials + Other). */
export function buildConsumptionChartData(
  rows: ConsumptionRow[],
  byMaterial: MaterialTotal[],
  topN: number,
  otherColor: string,
): ConsumptionChartData {
  if (!rows.length || !byMaterial.length) return { series: [], data: [] };

  const top = byMaterial.slice(0, topN);
  const topIds = new Set(top.map((m) => m.raw_material_id));
  const hasOther = byMaterial.length > topN;

  const series: ConsumptionChartSeries[] = top.map((m, idx) => ({
    key: `m_${m.raw_material_id}`,
    name: m.name,
    color: PALETTE[idx % PALETTE.length],
  }));
  if (hasOther) {
    series.push({ key: "other", name: "Other", color: otherColor });
  }

  const byDay = new Map<string, Record<string, string | number>>();
  for (const r of rows) {
    let bucket = byDay.get(r.day);
    if (!bucket) {
      bucket = { day: r.day };
      for (const s of series) bucket[s.key] = 0;
      byDay.set(r.day, bucket);
    }
    const key = topIds.has(r.raw_material_id) ? `m_${r.raw_material_id}` : "other";
    bucket[key] = roundTo(Number(bucket[key] ?? 0) + r.kg, 3);
  }

  const data = Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => v);
  return { series, data };
}

export type WastageChartPoint = {
  day: string;
  wastage_pct: number | null;
  input_kg: number;
  output_kg: number;
  wastage_kg: number | null;
  high_wastage: boolean;
  data_error: boolean;
};

export function buildWastageChartData(rows: WastageRow[]): WastageChartPoint[] {
  return rows.map((r) => ({
    day: r.day,
    wastage_pct: r.data_error ? null : r.wastage_pct,
    input_kg: r.input_kg,
    output_kg: r.output_kg,
    wastage_kg: r.data_error ? null : r.wastage_kg,
    high_wastage: r.high_wastage,
    data_error: r.data_error,
  }));
}

export type WastageVerdict = { status: Status | null; word: string | null; sentence: string; pct: number | null };

/** One day's wastage as a status, its word and a plain sentence. The limit is the API's `threshold_pct`; without it there is no status. */
export function wastageVerdict(inputKg: number, outputKg: number, thresholdPct: number | null | undefined): WastageVerdict {
  const d = dayWastage(inputKg, outputKg, thresholdPct ?? 15);
  if (d.dataError) {
    const sentence =
      d.inputKg < 0 || d.outputKg < 0
        ? "Kilograms cannot be negative. Check the entries."
        : "Finished goods weigh more than the raw materials. Check the kilograms.";
    return { status: "watch", word: "Check entries", pct: null, sentence };
  }
  if (d.wastagePct == null) {
    return { status: null, word: null, pct: null, sentence: "Enter the raw materials used to see the wastage." };
  }
  const figure = `Wastage is ${pct(d.wastagePct)}`;
  const status = statusFor(d.wastagePct, thresholdPct == null ? null : { problem: thresholdPct }, "lower");
  if (!status || thresholdPct == null) return { status: null, word: null, pct: d.wastagePct, sentence: `${figure}.` };
  const high = status === "problem";
  return {
    status,
    word: high ? "High wastage" : "Within limit",
    pct: d.wastagePct,
    sentence: `${figure}, ${high ? "above" : "within"} the ${pct(thresholdPct)} limit.`,
  };
}
