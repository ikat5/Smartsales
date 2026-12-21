import type { ReportData } from "./report";

export type Range = 7 | 30 | 90;
export type Point = { day: string; sales: number };

const DAY = 86_400_000;
const shift = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);

/** The from/to dates for `range` days ending today, and the same span before it (for the delta). ISO "YYYY-MM-DD". */
export function rangeDates(today: string, range: Range) {
  return { from: shift(today, 1 - range), to: today, prevFrom: shift(today, 1 - 2 * range), prevTo: shift(today, -range) };
}

/** One point per calendar day from `from` to `to`, reading `key` from the report rows. A day with no row is 0; duplicate days are summed. */
export function seriesOf(report: ReportData | undefined, from: string, to: string, key: string): Point[] {
  const by = new Map<string, number>();
  for (const r of report?.rows ?? []) {
    const v = Number(r[key]);
    by.set(String(r.day), (by.get(String(r.day)) ?? 0) + (Number.isFinite(v) ? v : 0));
  }
  const out: Point[] = [];
  for (let d = from; d <= to; d = shift(d, 1)) out.push({ day: d, sales: by.get(d) ?? 0 });
  return out;
}

export const velocitySeries = (report: ReportData | undefined, from: string, to: string) => seriesOf(report, from, to, "sales");
export const total = (s: Point[]) => s.reduce((a, p) => a + p.sales, 0);
