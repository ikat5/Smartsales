import { num, plural } from "./format";

/** 4213 becomes 4200: two significant figures from 100 up, whole numbers below, so a forecast claims no false precision. */
export function readable(n: number): number {
  if (!Number.isFinite(n)) return n;
  if (Math.abs(n) < 100) return Math.round(n);
  const step = 10 ** (Math.floor(Math.log10(Math.abs(n))) - 1);
  return Math.round(n / step) * step;
}

/**
 * "About 4,200 units next week, most likely between 3,800 and 4,700."
 * The range appears only when both ends exist. A range that does not hold the middle figure gives null (no sentence beats a misleading one).
 */
export function forecastSentence({ mid, low, high, unit = ["unit", "units"], period = "next week" }: { mid: number; low?: number | null; high?: number | null; unit?: [string, string]; period?: string }): string | null {
  if (!Number.isFinite(mid) || mid < 0) return null;
  if ((low != null && (!Number.isFinite(low) || low > mid)) || (high != null && (!Number.isFinite(high) || high < mid))) return null;
  if (mid === 0) return `No ${unit[1]} expected ${period}.`;
  const lo = low != null && high != null ? readable(low) : null;
  const hi = low != null && high != null ? readable(high) : null;
  const range = lo != null && hi != null && lo !== hi ? `, most likely between ${num(lo)} and ${num(hi)}` : "";
  return `About ${plural(readable(mid), unit[0], unit[1])} ${period}${range}.`;
}

/** One sentence for a cost-against-volume line: where it starts, where it ends, which way it went. */
export function costTrendSentence(points: { units_day: number; bdt_per_unit: number }[]): string | null {
  if (points.length < 2) return null;
  const a = points[0], b = points[points.length - 1];
  const money = (v: number) => `৳${num(v, 2)}`;
  if (Math.abs(b.bdt_per_unit - a.bdt_per_unit) <= 0.005 * a.bdt_per_unit) return `The cost per unit stays about ${money(a.bdt_per_unit)} from ${num(a.units_day)} to ${num(b.units_day)} units a day.`;
  return `The cost per unit ${b.bdt_per_unit < a.bdt_per_unit ? "falls" : "rises"} from ${money(a.bdt_per_unit)} at ${num(a.units_day)} units a day to ${money(b.bdt_per_unit)} at ${num(b.units_day)} units a day.`;
}

/** Lower end of a value axis: zero for positive data, the lowest value when something is negative. */
export const axisMin = (values: number[]) => Math.min(0, ...values.filter(Number.isFinite));
