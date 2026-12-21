import { bdt, longDate, num, pct, shortDate } from "./format";
import { statusFor, type Status } from "./status";
import { alertLimits, type VisitTimeSettings } from "./visitTime";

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

/** Table foot: the sum of each number and money column, written like its cells; other columns empty, "Total" in the first column when it holds no sum. Null for no rows. */
export function totalsRow(columns: ReportColumn[], rows: ReportRow[]): string[] | null {
  if (!rows.length) return null;
  const cells = columns.map((c) => (c.kind === "number" || c.kind === "money" ? cellText(c.kind, rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0)) : ""));
  if (cells[0] === "") cells[0] = "Total";
  return cells;
}

/** One line for the collapsed filter bar on phones: "Today, all rows", "14 Dec to 20 Dec, matching “Hasan”, by Person (SR)". */
export function filterSummary(f: Filters, from: string | undefined, to: string | undefined, groupLabel: string, today: string): string {
  const period = !from || !to ? "Default dates" : from === to ? (from === today ? "Today" : shortDate(from)) : `${shortDate(from)} to ${shortDate(to)}`;
  const q = f.q.trim();
  return [period, q ? `matching “${q}”` : "all rows", ...(f.group === "overall" ? [] : [`by ${groupLabel}`])].join(", ");
}

/** A word and a status for one report row, shown through StatusPill; null when the row has no value to rate. */
export type RowStatus = { status: Status; label: string };
export type StatusRule = (row: ReportRow) => RowStatus | null;

/** A count above zero is a problem (late arrivals, breaches). The server already decided what counts. */
export const countRule = (key: string, bad: string, ok: string): StatusRule => (row) => {
  const s = statusFor(row[key] == null || row[key] === "" ? null : Number(row[key]), { problem: 0 }, "lower");
  return s && { status: s, label: s === "good" ? ok : bad };
};

/** Average visit minutes against the company's configured limits (alertLimits); the limits themselves are fine. */
export const visitRule = (settings: VisitTimeSettings | undefined): StatusRule => (row) => {
  if (!settings || row.minutes == null) return null;
  const { shortBelow, longAbove } = alertLimits(settings), m = Number(row.minutes);
  if (statusFor(m, { problem: shortBelow }, "higher") === "problem") return { status: "problem", label: "Short visit" };
  if (statusFor(m, { problem: longAbove }, "lower") === "problem") return { status: "problem", label: "Long visit" };
  return { status: "good", label: "Normal length" };
};
