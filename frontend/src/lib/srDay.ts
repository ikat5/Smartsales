// The salesman's day as his screens show it: one list of stops, what to do at each, and why a shop was missed. The server decides everything again.
import type { Key } from "./i18n";
import { translate, type Lang } from "./i18n";
import { digits, money, type Plan } from "./order";

export type Stop = Plan["routes"][number]["shops"][number];
/** Every stop of the day in walking order. */
export const stopsOf = (p: Plan | undefined): Stop[] => (p?.routes ?? []).flatMap((r) => r.shops).sort((a, b) => (a.no ?? a.seq) - (b.no ?? b.seq));
export const isDone = (s: Pick<Stop, "status">) => s.status === "ordered" || s.status === "no_order";
/** What stops a visit: work has not started, or has ended. Nothing stops it without internet: the start may have been impossible. The server decides again. */
export const visitStop = (d: { attendance: unknown; ended_at?: string | null } | undefined, offline: boolean): "start" | "again" | null =>
  offline || !d ? null : !d.attendance ? "start" : d.ended_at ? "again" : null;
/** An order the salesman can hand over now: the dealer has accepted it. */
export const readyOrders = (s: Stop) => (s.orders ?? []).filter((o) => o.status !== "requested");

/** The first open visit, else the first stop that is not visited. */
export const nextStop = (stops: Stop[]) => stops.find((s) => s.status === "open") ?? stops.find((s) => !isDone(s)) ?? null;
export const movedCount = (stops: Stop[]) => stops.filter((s) => !!s.moved_from).length;
export const dotState = (s: Stop, next: Stop | null) => (isDone(s) ? "done" : s.id === next?.id ? "now" : s.moved_from ? "moved" : "left");

/** Accepted orders whose day has passed. */
export const lateOrders = (s: Stop, today: string) => readyOrders(s).filter((o) => o.delivery_day < today);

/** What there is to do at a shop: "Deliver, collect ৳ 2,400". Without a delivery or a due: take an order. */
export function jobsText(s: Stop, lang: Lang): string {
  const n = readyOrders(s).length, owes = (s.owed ?? 0) > 0;
  const parts = [n ? translate(lang, "jobDeliver", { n }) : null, owes ? translate(lang, "jobCollect", { amount: money(s.owed!, lang) }) : null].filter(Boolean) as string[];
  if (!parts.length || (!n && !s.only_jobs)) parts.unshift(translate(lang, "jobOrder"));
  return digits(parts.join(", "), lang);
}

/** Why there is no order, in the order of the design. The server accepts older words too. */
export const NO_ORDER = ["no_need", "owner_away", "closed", "price", "due", "no_stock", "refused", "other"] as const;
export type NoOrder = (typeof NO_ORDER)[number];
export const needsComment = (w: NoOrder | null) => w === "owner_away" || w === "closed" || w === "refused" || w === "other";

export const MISS_WHY = ["no_time", "road", "rain", "vehicle", "market_closed", "other"] as const;
export type MissWhy = (typeof MISS_WHY)[number];
export type DayEnd = { day: string; planned: number; visited: number; ended: { ended_at: string; ended_by: string } | null; sold: number; collected: number; missed: { id: number; name: string; days: number; reason: string | null; picture?: string | null }[] };
export type MissAnswers = Record<number, { reason: MissWhy; note: string }>;

/** The first thing that stops "Finish day": a shop without a reason, or "other" without words. */
export function endProblem(d: Pick<DayEnd, "missed">, a: MissAnswers): { key: Key; shop: string } | null {
  for (const s of d.missed) {
    if (!a[s.id]) return { key: "endNeedWhy", shop: s.name };
    if (a[s.id].reason === "other" && !a[s.id].note.trim()) return { key: "endNeedNote", shop: s.name };
  }
  return null;
}
export const endPayload = (a: MissAnswers) => ({ reasons: Object.entries(a).map(([id, x]) => ({ shop_id: Number(id), reason: x.reason, note: x.note.trim() || null })) });

/** "06:12" since `from`. */
export function elapsed(from: number, now: number): string {
  const s = Math.max(0, Math.floor((now - from) / 1000)), two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/** The stops of today, to see what the dealer changed since the phone last showed them. */
export const routeMark = (stops: Stop[]) => stops.map((s) => `${s.id}:${s.name ?? s.owner_name ?? ""}`).join("|");
export function routeChanges(old: string | null, stops: Stop[]): { added: string[]; gone: string[]; order: boolean } | null {
  if (old === null || old === routeMark(stops)) return null;
  const before = new Map(old.split("|").filter(Boolean).map((x) => [Number(x.split(":")[0]), x.slice(x.indexOf(":") + 1)]));
  const now = new Set(stops.map((s) => s.id));
  const added = stops.filter((s) => !before.has(s.id)).map((s) => s.name ?? s.owner_name ?? ""), gone = [...before].filter(([id]) => !now.has(id)).map(([, n]) => n);
  return { added, gone, order: !added.length && !gone.length };
}

export type GoodsRow = { id: number; name: string; got: number; gone: number; back: number; left: number };
/** The goods of the day in two boxes. Planned goods are used first, so what is left of the extra goods is counted first; `back` is handed back, lost or damaged. */
export function goodsBoxes(goods: import("./dealerOps").GoodsOfDay[]) {
  const box = () => ({ rows: [] as GoodsRow[], got_amount: 0, gone_amount: 0 }), normal = box(), extra = box();
  for (const g of goods) {
    const extraLeft = Math.max(0, Math.min(g.extra - g.extra_delivered, g.remaining)), left = g.remaining - extraLeft;
    if (g.normal) normal.rows.push({ id: g.product_id, name: g.name, got: g.normal, gone: g.normal_delivered, left, back: Math.max(0, g.normal - g.normal_delivered - left) });
    if (g.extra) extra.rows.push({ id: g.product_id, name: g.name, got: g.extra, gone: g.extra_delivered, left: extraLeft, back: Math.max(0, g.extra - g.extra_delivered - extraLeft) });
    normal.got_amount += g.normal_amount ?? 0; normal.gone_amount += g.normal_delivered_amount ?? 0;
    extra.got_amount += g.extra_amount ?? 0; extra.gone_amount += g.extra_delivered_amount ?? 0;
  }
  return { normal, extra };
}

/** An order of the dealer's shops on the salesman's lists; the server works the pieces and amounts out. */
export type DayOrder = {
  id: number; order_no: string; shop_id: number; shop: string; market: string; status: "requested" | "placed" | "part_delivered" | "delivered" | "cancelled"; rest_open: boolean; channel: string; mine: boolean;
  order_day: string; delivery_day: string; lines: { product_id: number; name: string; qty: number; unit_price: number; delivered_qty: number | null; pending_qty: number }[];
  total: number; delivered_total: number; pending_qty: number; pending_total_value: number; cancelled_qty: number; cancelled_total_value: number;
};
export const ORDER_TABS = ["new", "bring", "part", "done", "gone"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];
/** `new` is every order written today, whatever became of it; the other lists are the state of the delivery. */
export function inTab(o: Pick<DayOrder, "status" | "rest_open" | "order_day">, tab: OrderTab, today: string): boolean {
  if (tab === "new") return o.order_day === today;
  return tab === (o.status === "requested" || o.status === "placed" ? "bring" : o.status === "cancelled" ? "gone" : o.rest_open ? "part" : "done");
}
