import { bdt, longDate, num, pct } from "./format";

export type Group = "person" | "area" | "region" | "overall";
export type GroupOption = { value: string; label: string };
export type ReportColumn = { key: string; label: string; kind: "text" | "number" | "money" | "pct" | "date" };
export type ReportRow = Record<string, unknown> & { source_tag: string };
export type ReportData = { date_from: string; date_to: string; group: string; columns: ReportColumn[]; rows: ReportRow[] };
export type Filters = { date_from?: string; date_to?: string; q: string; group: string };

export const GROUPS: { value: Group; label: string }[] = [
  { value: "overall", label: "Overall" },
  { value: "person", label: "Person (SR)" },
  { value: "area", label: "Area (market)" },
  { value: "region", label: "Region (district)" },
];

/** API address of a report. Empty filters are left out, so the server's own default dates apply. */
export function reportPath(endpoint: string, f: Filters, format?: "csv"): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ date_from: f.date_from, date_to: f.date_to, q: f.q.trim(), group: f.group, format })) if (v) p.set(k, v);
  return `${endpoint}?${p}`;
}

export function cellText(kind: ReportColumn["kind"], v: unknown): string {
  if (v == null || v === "") return "–";
  switch (kind) {
    case "number": return num(Number(v), 2);
    case "money": return bdt(Number(v));
    case "pct": return pct(Number(v));
    case "date": return longDate(String(v));
    default: return String(v);
  }
}

export const isNumeric = (c: ReportColumn) => ["number", "money", "pct"].includes(c.kind);
