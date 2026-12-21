import { shortDate } from "./format";

export type Range = 7 | 30 | 90;
export type Point = { day: string; sales: number };
/** Uploaded shop sales, from /company/shop-sales. `rows` end on the last day with sales; `latest` is one day, or a week when only its total is known. */
export type ShopSales = {
  last_day: string | null; rows: { day: string; sales: number; source_tag: string; spread: boolean }[]; // spread: a weekly total divided over its days
  latest: { start: string; end: string; sales: number; previous: number | null; source_tag: string } | null;
};
type Rows = { rows: Record<string, unknown>[] };

export const shopSalesPath = (range: Range) => `/company/shop-sales?days=${2 * range}`;

const DAY = 86_400_000;
const shift = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);

/** The from/to dates for `range` days ending today, and the same span before it (for the delta). ISO "YYYY-MM-DD". */
export function rangeDates(today: string, range: Range) {
  return { from: shift(today, 1 - range), to: today, prevFrom: shift(today, 1 - 2 * range), prevTo: shift(today, -range) };
}

/** One point per calendar day from `from` to `to`, reading `key` from the report rows. A day with no row is 0; duplicate days are summed. */
export function seriesOf(report: Rows | undefined, from: string, to: string, key: string): Point[] {
  const by = new Map<string, number>();
  for (const r of report?.rows ?? []) {
    const v = Number(r[key]);
    by.set(String(r.day), (by.get(String(r.day)) ?? 0) + (Number.isFinite(v) ? v : 0));
  }
  const out: Point[] = [];
  for (let d = from; d <= to; d = shift(d, 1)) out.push({ day: d, sales: by.get(d) ?? 0 });
  return out;
}

/** "Last 30 days" when the period ends today, else the day it ends on. */
export const periodLabel = (range: Range, end: string, today: string) => (end === today ? `Last ${range} days` : `${range} days to ${shortDate(end)}`);

export const velocitySeries = (report: Rows | undefined, from: string, to: string) => seriesOf(report, from, to, "sales");
export const total = (s: Point[]) => s.reduce((a, p) => a + p.sales, 0);
