// Rules of the dealer's app screens, apart from the components so they can be tested.
import type { DayPlan, Draft, PlanShop } from "./dayPlan";

export type Ask = {
  id: number; shop_id: number; shop: string; salesman_id: number; salesman: string; to_salesman_id: number | null; from_day: string; to_day: string | null;
  missed_days: number; problem: "far" | "full" | "three" | "no_day" | "no_work" | "many"; added_km: number | null; other: { id: number; name: string } | null; later: string | null;
};
/** A salesman who did not work, or missed very many: those shops are shared in one go, so they are one question. */
export const isShared = (a: Pick<Ask, "problem">) => a.problem === "no_work" || a.problem === "many";
/** The questions a dealer sees, one per shared day. `n`: how many shops it is about. */
export function questions(asks: Ask[]): (Ask & { n: number })[] {
  const out: (Ask & { n: number })[] = [];
  for (const a of asks) {
    const same = isShared(a) ? out.find((x) => isShared(x) && x.salesman_id === a.salesman_id && x.from_day === a.from_day) : undefined;
    if (same) same.n++;
    else out.push({ ...a, n: 1 });
  }
  return out;
}

type Line = { product_id: number; product_name: string; qty: number };
/** What the dealer can send of an order: everything, or what is free. `null` stock: the dealer keeps none here, so nothing is checked. */
export function canSend(lines: Line[], free: Map<number, number> | null): { send: Record<number, number>; short: Line[] } {
  const send: Record<number, number> = {}, short: Line[] = [];
  for (const l of lines) {
    const have = free ? Math.max(0, free.get(l.product_id) ?? 0) : l.qty;
    if (have < l.qty) { send[l.product_id] = have; short.push({ ...l, qty: have }); }
  }
  return { send, short };
}

/** The curve of the last days as an SVG path: a line, and the area below it. Empty without two days. */
export function curve(days: number[], w: number, h: number): { line: string; area: string; end: [number, number] } | null {
  if (days.length < 2) return null;
  const top = Math.max(...days, 1), p = days.map((v, i): [number, number] => [(i * w) / (days.length - 1), h - (v / top) * h]);
  const line = p.map(([x, y], i) => { // a soft bend between two days that never leaves their heights
    if (!i) return `M${x} ${y.toFixed(1)}`;
    const [a, b] = p[i - 1], m = ((a + x) / 2).toFixed(1);
    return `C${m} ${b.toFixed(1)} ${m} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join("");
  return { line, area: `${line}V${h * 2}H0Z`, end: p[p.length - 1] };
}

/** The stop goes to another place in the order. */
export function moveStop(d: Draft, sid: number, from: number, to: number): Draft {
  const shops = [...(d[sid]?.shops ?? [])];
  if (from < 0 || to < 0 || from >= shops.length || to >= shops.length) return d;
  shops.splice(to, 0, ...shops.splice(from, 1));
  return { ...d, [sid]: { ...d[sid], shops } };
}

/** The shops that were missed before and are on this salesman's list in the plan, still on it in the draft or not. */
export const movedShops = (p: DayPlan, sid: number): PlanShop[] => p.salesmen.find((m) => m.id === sid)?.shops.filter((s) => s.moved_from) ?? [];
/** Moved shops that are on no list any more, with the dealer's reason; without a reason the server would bring them back. */
export function removedPayload(p: DayPlan, d: Draft, why: Record<number, string>) {
  const on = new Set(Object.values(d).flatMap((x) => x.shops));
  return p.salesmen.flatMap((m) => m.shops).filter((s) => s.moved_from && !on.has(s.id) && why[s.id]).map((s) => ({ shop_id: s.id, reason: why[s.id] }));
}

export type BuyProduct = { id: number; name: string; category: string | null; case_size: number; price: number; picture: string | null; free: number | null; days_left: number | null; low: boolean; suggested: number; coming?: number };
export type CompanyOrder = {
  id: number; dealer: string; status: "asked" | "approved" | "rejected" | "sent" | "cancelled"; note: string | null; asked_at: string; decided_at: string | null; answer: string | null;
  challan_no: string | null; sent_day: string | null; total: number; approved_total: number | null; expected_day?: string | null; complete?: boolean; received_total?: number; remaining_total?: number;
  lines: { product_id: number; name: string; cartons: number; price: number; case_size?: number | null; approved?: number | null; sent?: number; received?: number; remaining?: number; amount?: number | null; received_amount?: number | null; remaining_amount?: number | null }[];
};
const SOON = 7; // days: what lasts shorter is "running low"
export const runningLow = (p: BuyProduct) => p.low || p.suggested > 0 || (p.days_left !== null && p.days_left < SOON);

export type MissedRow = { id: number; name: string; dealer: string | null; planned: number; visited: number; missed: number; moved: number; moved_visited: number; reasons: Record<string, number> };
export type MissedReport = { since: string; until: string; salesmen: MissedRow[]; waiting?: { shop: string; salesman: string; dealer: string; missed_days: number; from_day: string; status: string; to_day: string | null }[] };
export type Doubtful = { id: number; visit_ts: string; shop: string; salesman: string; verdict: string; verdict_why: string | null; distance_m: number | null; end_distance_m: number | null; comment: string | null; has_order: boolean };
export type DayOff = { id: number; day: string; salesman_id: number | null; salesman: string | null; name: string | null };
export type RouteNumbers = { extra_km: number; extra_min: number; early_min: number; near_km: number; most: number; many: number; end: string; weekly_off: number[]; visit_radius_m: number; visit_accuracy_m: number; day_close_time?: string };

/** Cartons and money of the lines the dealer chose. */
export function buyTotal(products: { id: number; price: number }[], qty: Record<number, number>) {
  return products.reduce((s, p) => ({ cartons: s.cartons + (qty[p.id] ?? 0), money: s.money + (qty[p.id] ?? 0) * p.price }), { cartons: 0, money: 0 });
}

/** The company's answer to a dealer's order: what is typed, or all that was asked. Null when a number is not possible. */
export function approval(lines: { product_id: number; cartons: number }[], typed: Record<number, string>): { lines: { product_id: number; cartons: number }[]; less: boolean } | null {
  const out = lines.map((l) => ({ product_id: l.product_id, cartons: /^\d+$/.test((typed[l.product_id] ?? String(l.cartons)).trim()) ? Number(typed[l.product_id] ?? l.cartons) : -1 }));
  if (out.some((x, i) => x.cartons < 0 || x.cartons > lines[i].cartons)) return null;
  return { lines: out, less: out.some((x, i) => x.cartons < lines[i].cartons) };
}
