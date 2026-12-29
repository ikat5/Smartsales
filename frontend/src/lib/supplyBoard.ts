// The dealer's product board and the goods the company still owes. The server works the numbers out; here is only their order.
import type { CompanyOrder } from "./dealerApp";

export type Level = "ok" | "low" | "critical" | "out" | "coming";
export type BoardProduct = {
  id: number; name: string; picture: string | null; case_size: number | null; price: number | null; store: number; with_salesmen: number; free: number; coming: number; ordered: number; delivered_today: number;
  days_left: number | null; suggested: number; suggested_qty: number; state: Level | null; ordered_amount: number | null; store_amount: number | null; with_salesmen_amount: number | null; suggested_qty_amount: number | null;
};
export type Board = { tracked: boolean; cover_days: number; products: BoardProduct[] };
export type Measure = "demand" | "stock" | "buy";
const RANK: Record<Level, number> = { out: 0, critical: 1, low: 2, coming: 3, ok: 4 };
export const LEVEL_TONE: Record<Level, "bad" | "wait" | "navy" | "good"> = { out: "bad", critical: "bad", low: "wait", coming: "navy", ok: "good" };

/** What needs the dealer first is on top, then what shops want most. */
export const urgentFirst = (ps: BoardProduct[]) => [...ps].sort((a, b) => (a.state ? RANK[a.state] : 5) - (b.state ? RANK[b.state] : 5) || b.ordered - a.ordered || a.name.localeCompare(b.name));
export const measure = (p: BoardProduct, m: Measure) => (m === "demand" ? p.ordered : m === "stock" ? p.store + p.with_salesmen : p.suggested_qty);
export const measureMoney = (p: BoardProduct, m: Measure) => (m === "demand" ? p.ordered_amount : m === "stock" ? (p.store_amount ?? 0) + (p.with_salesmen_amount ?? 0) : p.suggested_qty_amount) ?? 0;
/** The products with the most of one measure; nothing with zero. */
export const topOf = (ps: BoardProduct[], m: Measure, n = 6) => ps.filter((p) => measure(p, m) > 0).sort((a, b) => measure(b, m) - measure(a, m)).slice(0, n);
/** Orders to the company that still bring goods. */
export const stillComing = (os: CompanyOrder[]) => os.filter((o) => ["asked", "approved", "sent"].includes(o.status) && !o.complete);

/** Pieces and money of all orders to the company at each step. Cancelled and refused ones brought nothing. */
export function goodsSums(orders: CompanyOrder[]) {
  const zero = () => ({ qty: 0, amount: 0 }), out = { asked: zero(), approved: zero(), sent: zero(), got: zero(), coming: zero() };
  const add = (k: keyof typeof out, qty: number, price: number) => { out[k].qty += qty; out[k].amount = Math.round((out[k].amount + qty * price) * 100) / 100; };
  for (const o of orders) for (const l of o.lines) {
    const size = l.case_size ?? 0, each = size ? l.price / size : 0;
    if (o.status !== "cancelled") add("asked", l.cartons * size, each);
    add("approved", (l.approved ?? 0) * size, each);
    add("sent", (l.sent ?? 0) * size, each);
    add("got", l.received ?? 0, each);
    if (o.status === "sent") add("coming", l.remaining ?? 0, each);
  }
  return out;
}
