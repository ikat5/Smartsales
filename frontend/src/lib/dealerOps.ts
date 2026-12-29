import type { Key } from "./i18n";
import { parseQty } from "./order";
import type { Photo } from "./shop";

// Dealer stock, returns, day closings and shop accounts. The server checks everything again.
export type StockProduct = { id: number; name: string; case_size: number | null; picture?: string | null; store: number; with_salesmen: number; damaged: number; ordered: number; free: number; days_left: number | null; low: boolean };
export type Stock = { tracked: boolean; products: StockProduct[]; salesmen: { id: number; name: string; stock: { product_id: number; name: string; qty: number }[] }[] };
export const STOCK_KINDS = ["count", "receive", "issue", "take_back", "damage", "lost", "write_off"] as const;
export type StockKind = (typeof STOCK_KINDS)[number];
export const needsSalesman = (k: StockKind) => k === "issue" || k === "take_back";
export const stockKey = (k: string): Key => `st_${k}` as Key;

/** Typed pieces as lines: empty boxes are left out; 0 counts only when the store was counted. */
export const stockLines = (typed: Record<number, string>, kind: StockKind) =>
  Object.entries(typed).filter(([, v]) => v.trim() !== "").map(([id, v]) => ({ product_id: Number(id), qty: parseQty(v) })).filter((l) => l.qty > 0 || kind === "count");

export type Return = {
  id: number; day: string; shop: string; product: string; qty: number; reason: string; note: string | null; status: "requested" | "approved" | "rejected" | "closed";
  decision: "credit" | "replace" | "none" | null; credit: number | null; decision_note: string | null; price: number | null; photos?: Photo[];
  amount?: number | null; collected_at?: string | null; handed_at?: string | null; salesman?: string | null; paid?: "yes" | "part" | "no" | null;
};

export type ClosingLine = { product_id: number; name: string; expected: number; counted: number; amount?: number | null };
export type Closing = { id: number; day: string; salesman?: string; submitted_at: string; cash_expected: number; cash_counted: number; stock: ClosingLine[]; note: string | null; accepted_at: string | null; dealer_note: string | null };
export type GoodsOfDay = {
  product_id: number; name: string; price: number | null; before: number; received: number; normal: number; extra: number; delivered: number; normal_delivered: number; extra_delivered: number; handed_back: number; lost: number; remaining: number;
  normal_amount: number | null; extra_amount: number | null; delivered_amount: number | null; normal_delivered_amount: number | null; extra_delivered_amount: number | null; remaining_amount: number | null; handed_back_amount: number | null;
};
export type MyClosing = { cash: number; other: Record<string, number>; stock: { product_id: number; name: string; qty: number }[]; last: Closing | null;
  today?: { collected: number; submitted: number; goods: GoodsOfDay[]; returns: Return[]; ended_at: string | null; closed: boolean; missed: { id: number; name: string; reason: string | null; note: string | null }[] };
};
/** How far the count is from the book, while it is being typed: money, and pieces of any product that are too few or too many. */
export function closingGap(book: Pick<MyClosing, "cash" | "stock">, cash: number | "invalid" | null, counted: Record<number, string>): { cash: number; pieces: number } {
  return {
    cash: typeof cash === "number" ? Math.round((cash - book.cash) * 100) / 100 : 0,
    pieces: book.stock.reduce((s, x) => s + ((counted[x.product_id] ?? "").trim() ? Math.abs(parseQty(counted[x.product_id]) - x.qty) : 0), 0),
  };
}
export const matches = (c: Closing) => c.cash_expected === c.cash_counted && c.stock.every((l) => l.expected === l.counted);

/** What stops the salesman's hand-over: every number must be typed (0 too), and a difference needs a reason. */
export function closingProblem(book: MyClosing, cash: number | null, counted: Record<number, string>, note: string): Key | null {
  if (cash === null || book.stock.some((s) => !(counted[s.product_id] ?? "").trim())) return "clNeedCount";
  const same = cash === book.cash && book.stock.every((s) => parseQty(counted[s.product_id]) === s.qty);
  return same || note.trim().length > 2 ? null : "clNeedNote";
}

export type Entry = {
  kind: "delivery" | "payment" | "older_due" | "return" | "reversal" | "adjust"; id: number; day: string; order_no: string | null; debit: number; credit: number | null; method: string | null;
  note: string | null; reversed: boolean; salesman: string | null; balance: number;
  open?: number | null; // what is still unpaid of a delivery or an older due; money pays the oldest one first
};
export type Account = { credit_limit?: number | null; owed: number; promised_day: string | null; unknown: number; entries: Entry[] };
/** Change of the due: goods and older dues add, money and credits take off. */
export const change = (e: Entry) => (e.kind === "delivery" ? e.debit : e.debit - (e.credit ?? 0));
export const canReverse = (e: Entry) => (e.kind === "payment" || e.kind === "older_due" || e.kind === "adjust") && !e.reversed;

export type DealerToday = {
  day: string; orders: { waiting: number; today: number; late: number }; money: { owed: number; due: number; due_shops: number };
  salesmen: { id?: number; name: string; market: string | null; checked_in_at: string | null; ended: boolean; shops: number; visited: number }[];
  stock: { tracked: boolean; low: string[] }; returns: number; closings: number; new_shops: number; emergencies?: import("./emergency").Emergency[]; holiday?: string | null; messages?: number; receipts?: number; morning?: number;
  problems?: { salesman: string; phone: string | null; ts: string; what: "vehicle" | "road" | "accident" | "other"; note: string | null }[]; plan_saved: boolean; plan_auto_at: string | null; assigned_today?: boolean; office?: boolean;
  asks?: import("./dealerApp").Ask[]; doubtful?: number; sales?: { today: number; week_ago: number; days: number[] };
};
