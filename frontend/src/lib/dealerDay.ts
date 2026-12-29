// Shapes of the dealer's daily numbers: performance, shop accounts, cash book, period report. The server works every number out.
import type { Return } from "./dealerOps";
import type { PayMethod } from "./delivery";
import type { ShopOrder } from "./shop";

export type DayState = "present" | "late" | "leave" | "no_route" | "waiting" | "absent";
export type WorkSums = {
  assigned: number; completed: number; visited: number; orders: number; sold: number; deliveries: number; delivered_qty: number; delivered_amount: number; collected: number; returns: number; new_shops: number; verified_shops: number;
};
export type WorkedDay = WorkSums & { day: string; state: DayState; leave: string | null; checked_in_at: string | null };
export type PeriodSums = WorkSums & { present: number; late: number; leave: number; absent: number; completion_pct: number | null };
export type Performance = { date_from: string; date_to: string; salesmen: (PeriodSums & { id: number; name: string; days: WorkedDay[] })[]; days: (PeriodSums & { day: string })[] };
export type MonthDays = { month: string; totals: PeriodSums; days: WorkedDay[] };

export type ShopNumbers = {
  id: number; code: string | null; name: string; owner_name: string | null; phone: string | null; address: string | null; closed: string | null; market_id: number | null; market: string | null; salesman_id: number | null; salesman: string | null;
  lon: number | null; lat: number | null; orders: number; requested: number; pending: number; completed: number; cancelled: number; delivered_qty: number; sales: number; pending_qty: number; pending_amount: number; paid: number; credits: number; older_dues: number;
  last_order: string | null; last_delivery: string | null; next_delivery: string | null; last_payment: string | null; last_visit: string | null; owed: number; promised_day: string | null; unknown: number;
};
export type ShopHistory = { shop: ShopNumbers | null; orders: ShopOrder[]; returns: Return[]; assignments: { day: string; salesman: string; result: string | null; miss_reason: string | null }[] };
export type ShopView = "all" | "owes" | "pending" | "promised";
/** Shops that match the words and the choice; the one that owes most comes first. */
export function pickShops(shops: ShopNumbers[], text: string, view: ShopView, salesman: number): ShopNumbers[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return shops.filter((s) => {
    const all = [s.name, s.code, s.owner_name, s.phone, s.market].join(" ").toLowerCase();
    return words.every((w) => all.includes(w)) && (!salesman || s.salesman_id === salesman) && (view === "all" || (view === "owes" ? s.owed > 0 : view === "pending" ? s.pending + s.requested > 0 : !!s.promised_day));
  }).sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name));
}

export const BOOK_KINDS = ["payment", "reversal", "credit", "older_due", "sale", "hand_over", "company_payment", "company_reversal", "company_note"] as const;
export type BookKind = (typeof BOOK_KINDS)[number];
export type BookEntry = { kind: BookKind; id: string; at: string; amount: number; cash: number; party: string | null; salesman: string | null; method: string | null; reference: string | null; note: string | null; reversed: boolean; held_by: "dealer" | "salesman" | null };
export type DealerBook = {
  date_from: string; date_to: string; entries: BookEntry[]; more: boolean; methods: Record<string, number>; with_salesmen: { id: number; name: string; cash: number }[];
  totals: { sales: number; received: number; handed_over: number; credits: number; to_company: number; balance: number };
};
export type BookView = "all" | "shops" | "men" | "company" | "sales";
const OF: Record<Exclude<BookView, "all">, BookKind[]> = { shops: ["payment", "reversal", "credit", "older_due"], men: ["hand_over"], company: ["company_payment", "company_reversal", "company_note"], sales: ["sale"] };
export const pickEntries = (es: BookEntry[], v: BookView) => (v === "all" ? es : es.filter((e) => OF[v].includes(e.kind)));

type Row = { name: string | null; amount: number; qty?: number; trips?: number };
export type PeriodReport = {
  sales: number; collected: number; credits: number; orders: number; cancelled: number; failed: number; completed: number; pending: number; bought: number; bought_cartons: number; paid_company: number; delivered_qty: number; returned_qty: number;
  returned: Row[]; products: Row[]; shops: Row[]; salesmen: Row[]; money: { method: PayMethod; amount: number }[];
};
export type MonthRow = { month: string; sales: number; collected: number; credits: number; orders: number; cancelled: number; delivered_qty: number; returned_qty: number; bought: number; paid_company: number };

export type Span = "today" | "week" | "month" | "own";
/** First and last day of a quick choice. A week is the last seven days; a month starts at its first day. */
export function spanDays(s: Exclude<Span, "own">, today: string): [string, string] {
  if (s === "today") return [today, today];
  if (s === "month") return [`${today.slice(0, 8)}01`, today];
  return [new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 864e5).toISOString().slice(0, 10), today];
}
/** First and last day of a month "YYYY-MM"; the running month ends today. */
export function monthDays(month: string, today: string): [string, string] {
  const [y, m] = month.split("-").map(Number), last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return [`${month}-01`, last > today ? today : last];
}
/** The month `n` months before `month`. */
export function monthBefore(month: string, n = 1): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
}
