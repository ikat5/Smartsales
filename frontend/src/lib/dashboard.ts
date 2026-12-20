import { isProblem, type AlertList } from "./alerts";
import { deltaSentence, pct, plural } from "./format";
import type { ReportData, ReportRow } from "./report";
import type { Status } from "./status";

/** The most items "Attention today" lists; a longer list is a wall, so the rest is a count. */
export const MAX_ATTENTION = 3;

type ProductionToday = {
  day: string; exists: boolean; output_kg: number; wastage_pct: number | null; source_tag: string | null;
  high_wastage?: boolean; threshold_pct?: number | null; // the API's own limit
  recent_days: { day: string; output_kg: number }[];
};
/** What the four existing endpoints returned. A part that is missing did not load. */
export type Inputs = { alerts?: AlertList; production?: ProductionToday; trade?: ReportData; attendance?: ReportData };
export type Attention = { id: "alerts" | "production" | "trade" | "attendance"; status: Exclude<Status, "good">; text: string; href: string; action: string };
export type Kpi = { id: string; label: string; value: number | null; unit: "bdt" | "kg" | "count"; delta: { text: string; dir: "up" | "down" | "same" } | null; sub?: string; tag: string };

/** Today's date in Bangladesh as YYYY-MM-DD, whatever the computer's own zone. */
export const dhakaToday = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });

const PART_NAME = { alerts: "alerts", production: "production", trade: "trade", attendance: "field" } as const;
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const rowOf = (r: ReportData | undefined, day: string): ReportRow | undefined => r?.rows.find((x) => x.day === day);
const before = (r: ReportData | undefined, day: string): ReportRow | undefined => r?.rows.filter((x) => String(x.day) < day).sort((a, b) => String(b.day).localeCompare(String(a.day)))[0];

export function attention(inputs: Inputs, today: string) {
  const found: Attention[] = [];
  const { alerts, production, trade, attendance } = inputs;
  if (alerts) {
    const n = alerts.items.filter((a) => !a.seen_at && isProblem(a)).length;
    if (n) found.push({ id: "alerts", status: "problem", text: plural(n, "unread alert", "unread alerts"), href: "/company/alerts", action: "See alerts" });
  }
  if (production) {
    if (!production.exists) found.push({ id: "production", status: "watch", text: "No production entered for today yet", href: "/company/factory", action: "Open production" });
    else if (production.high_wastage) found.push({ id: "production", status: "problem", text: `Wastage was ${pct(production.wastage_pct)}, above the ${production.threshold_pct != null ? pct(production.threshold_pct, 0) + " " : ""}limit`, href: "/company/factory", action: "See production" });
  }
  if (trade && !num(rowOf(trade, today)?.lifted)) found.push({ id: "trade", status: "watch", text: "No dealer has lifted stock today", href: "/company/trade/lifting", action: "Record lifting" });
  const row = attendance?.rows[0];
  if (row && num(row.assigned) > 0 && num(row.present) === 0) found.push({ id: "attendance", status: "watch", text: `No salesman has checked in yet (${num(row.assigned)} expected)`, href: "/company/field/attendance", action: "See attendance" });

  const items = [...found.filter((i) => i.status === "problem"), ...found.filter((i) => i.status === "watch")];
  const notLoaded = (Object.keys(PART_NAME) as (keyof Inputs)[]).filter((k) => !inputs[k]).map((k) => PART_NAME[k]);
  const headline = items.length ? `${plural(items.length, "thing needs", "things need")} your attention today` : notLoaded.length ? `Nothing flagged, but ${new Intl.ListFormat("en").format(notLoaded)} did not load` : "Nothing needs attention today";
  return { items: items.slice(0, MAX_ATTENTION), more: Math.max(0, items.length - MAX_ATTENTION), notLoaded, headline };
}

export function kpis(inputs: Inputs, today: string): Kpi[] {
  const { production, trade, attendance } = inputs;
  const now = rowOf(trade, today);
  const prev = before(trade, today);
  const tag = (r?: { source_tag?: unknown } | null) => String(r?.source_tag ?? "estimated");
  const money = (id: string, label: string, key: string): Kpi => ({ id, label, unit: "bdt", value: now ? num(now[key]) : null, delta: now ? deltaSentence(num(now[key]), prev ? num(prev[key]) : null, "yesterday") : null, tag: tag(now) });
  const out = production?.exists ? production.output_kg : null;
  const lastOut = production?.recent_days.filter((d) => d.day < today).sort((a, b) => b.day.localeCompare(a.day))[0]?.output_kg;
  const att = attendance?.rows[0];
  return [
    money("sales", "Sales today", "sales"),
    money("cash", "Cash in today", "cash_in"),
    { id: "output", label: "Output today", unit: "kg", value: out, delta: deltaSentence(out, lastOut, "yesterday"), tag: tag(production) },
    { id: "present", label: "Salesmen present", unit: "count", value: att ? num(att.present) : null, delta: null, sub: att ? `of ${num(att.assigned)} expected` : undefined, tag: tag(att) },
  ];
}
