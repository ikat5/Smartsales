import { parseAmount, type PayMethod } from "./delivery";
import { en, translate, type Key, type Lang } from "./i18n";
import { cartTotal, digits, parseQty, type Cart, type Product } from "./order";

// Invoices, messages about money, goods from the company, suggestions and news. The server checks everything again.
export type Invoice = { number: string; at: string; lines: { product_id: number; sku: string; name: string; qty: number; unit_price: number; amount: number }[]; total: number; paid: number | null; method: string | null };
export type Invoices = {
  order: { order_no: string; order_day: string; shop: string; owner_name: string | null; shop_phone: string | null; dealer: string | null; dealer_phone: string | null; dealer_address: string | null; company: string; source_tag: string };
  invoices: Invoice[];
};

export type Message = {
  id: number; kind: "payment" | "dispute"; at: string; shop: string; phone: string | null; amount: number | null; method: PayMethod | null; reference: string | null; entry_kind: "order" | "ledger" | null; entry_id: number | null;
  note: string | null; status: "open" | "accepted" | "refused"; answer: string | null; order_no: string | null; entry_day: string | null; entry_paid: number | null; entry_due: number | null;
};
/** What stops "I paid": an amount, and the transaction number unless it was cash. */
export function paidProblem(f: { amount: string; method: PayMethod; reference: string }): Key | null {
  const a = parseAmount(f.amount);
  if (typeof a !== "number" || a <= 0) return "errInvalidAmount";
  return f.method !== "cash" && !f.reference.trim() ? "msgNeedRef" : null;
}

export type Arrival = { day: string; lines: { product_id: number; name: string; cartons: number; sent: number | null; received?: number; remaining?: number | null; remaining_amount?: number | null; price?: number | null }[] };
/** The dealer's count as lines; null while a box is empty. `differs` asks for a note. */
export function countedLines(a: Arrival, typed: Record<number, string>, damaged: Record<number, string> = {}): { lines: { product_id: number; qty: number; damaged: number }[]; differs: boolean } | null {
  if (a.lines.some((l) => !(typed[l.product_id] ?? "").trim())) return null;
  const lines = a.lines.map((l) => ({ product_id: l.product_id, qty: parseQty(typed[l.product_id]), damaged: parseQty(damaged[l.product_id] ?? "") }));
  const all = a.lines.map((l, i) => lines[i].qty + (l.received ?? 0)); // with what came before
  return { lines, differs: a.lines.some((l, i) => (l.sent != null && l.sent !== all[i]) || lines[i].damaged > 0) };
}

/** What arrived now while more is to come: only the typed products. Null when nothing was typed; `many` when it is more than what is still to come. */
export function partLines(a: Arrival, typed: Record<number, string>, damaged: Record<number, string> = {}) {
  const lines = a.lines.map((l) => ({ product_id: l.product_id, qty: parseQty(typed[l.product_id] ?? ""), damaged: parseQty(damaged[l.product_id] ?? "") })).filter((l) => l.qty > 0);
  return lines.length ? { lines, many: lines.some((l) => { const left = a.lines.find((x) => x.product_id === l.product_id)?.remaining; return left != null && l.qty > left; }), damaged: lines.some((l) => l.damaged > 0) } : null;
}

export type Refill = { needed: number; products: { product_id: number; name: string; qty: number; times: number; gap_days: number; since_days: number; state: "due" | "stopped" | "later" }[] };
/** Only what asks for something now. */
export const refillNow = (r: Refill) => r.products.filter((p) => p.state !== "later");

/** By how much this order takes the shop over the limit its dealer set; 0 without a limit. Open orders count: they become a due. */
export const overLimit = (limit: number | null | undefined, owed: number | null | undefined, open: number, add: number): number =>
  limit == null ? 0 : Math.max(0, Math.round(((owed ?? 0) + open + add - limit) * 100) / 100);
export const cartOver = (limit: number | null | undefined, owed: number | null | undefined, open: number, cart: Cart, products: Product[]) => overLimit(limit, owed, open, cartTotal(cart, products));

export type News = { unread: number; items: { at: string; kind: string; subject: string | null; note: string | null; unread: boolean }[] };
/** Text of one piece of news; a kind this version does not know is shown as it is written. */
export const newsText = (kind: string, lang: Lang): string => (`nw_${kind}` in en ? translate(lang, `nw_${kind}` as Key) : kind.replaceAll("_", " "));
/** The page that belongs to it, for each role. */
const NEWS_PAGE: Record<string, [RegExp, string][]> = {
  shop: [[/^order/, "/shop/orders"], [/./, "/shop/account"]],
  dealer: [[/^problem|^em_/, "/dealer/live"], [/order|delivery|cancelled/, "/dealer/orders"], [/^shop_/, "/dealer/messages"], [/^hand/, "/dealer/closings"], [/./, "/dealer"]],
  sr: [[/^em_/, "/sr/emergency"], [/^shop_/, "/sr/orders"], [/^hand/, "/sr/closing"], [/./, "/sr/shops"]],
};
export const newsPage = (role: string, kind: string) => NEWS_PAGE[role]?.find(([r]) => r.test(kind))?.[1] ?? "/";

export const NO_ORDER_WHY = ["closed", "owner_away", "no_need", "no_money", "other"] as const;
export type NoOrderWhy = (typeof NO_ORDER_WHY)[number];

export type SrMonth = { month: string; products: { product_id: number; name: string; target: number; delivered: number; amount: number }[]; amount: number; visits: number; visits_with_order: number; collected: number };
export const percent = (part: number, whole: number, lang: Lang) => (whole > 0 ? digits(`${Math.round((part / whole) * 100)}%`, lang) : "–");
