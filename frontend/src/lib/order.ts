import type { Reason } from "./dayPlan";
import { translate, type Key, type Lang } from "./i18n";

// Orders are in pieces. The server decides every price and time; the phone sends only product, pieces and "refused".
export type Product = { id: number; name: string; price: number; case_size: number | null; free?: number | null; category?: string | null; picture?: string | null };
export type Cart = Record<number, { qty: number; refused: boolean }>;
export type ShopStatus = "open" | "ordered" | "no_order" | null;
/** An order that is not finished; the salesman brings it and does not write it a second time. */
export type OpenOrder = { id: number; order_no: string; status: "requested" | "placed" | "part_delivered"; rest_open: boolean; channel: string; delivery_day: string; total: number; left_total?: number; items?: { name: string; qty: number }[] };
export type Due = { phone: string | null; reasons: Reason[]; owed: number | null; promised_day: string | null; orders: OpenOrder[]; credit_limit?: number | null };
/** What the shop still gets, in money: after a part delivery that is less than the order. */
/** An open order at any shop of the dealer. */
export type DealerOrder = OpenOrder & { shop_id: number; shop: string; market: string };
export const toDeliver = (o: Pick<OpenOrder, "total" | "left_total">) => o.left_total ?? o.total;

/** Place, picture, and where a stop came from: `moved_from` is the day it was missed, `only_jobs` what is left to do there. */
export type StopFacts = { no: number; lon: number | null; lat: number | null; address: string | null; picture: string | null; moved_from: string | null; missed_days: number; only_jobs: string[] | null; visit_ts: string | null; verdict: string | null; result: string | null };

export type Plan = {
  market: { id: number; name: string } | null;
  routes: { id: number; name: string; shops: ({ id: number; name: string | null; owner_name: string | null; seq: number; visit_id: number | null; status: ShopStatus } & Partial<Due> & Partial<StopFacts>)[] }[];
};
export type OrderReply = {
  visit_id: number;
  minutes: number | null;
  failed: number;
  failed_today: number;
  verdict?: string | null;
  order: { id: number; order_no: string; status: "requested" | "cancelled"; delivery_day: string; total: number; lines: number } | null;
};

const MAX_QTY = 100_000; // same limit as the API

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export const toLatin = (text: string) => text.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

/** Digits as the language prints them: Bengali digits in Bangla, as they are in English. Static text only (DESIGN.md 3.1). */
export const digits = (text: string, lang: Lang): string => (lang === "bn" ? text.replace(/\d/g, (d) => BN_DIGITS[Number(d)]) : text);

const taka = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }); // lakh grouping; 10.5 stays 10.5

/** `৳`, a space that never breaks, and lakh grouping, in the digits of `lang`. */
export const money = (v: number, lang: Lang): string => digits("৳\u00a0" + taka.format(v), lang);

/** Whole pieces only; Bengali digits count; anything else (empty, a minus, a decimal point, letters) is 0 so a typo never becomes a big order. */
export const parseQty = (text: string): number => (/^\s*\d+\s*$/.test(toLatin(text)) ? Math.min(Number(toLatin(text)), MAX_QTY) : 0);

/** The + and − buttons: one piece up or down, kept between 0 and the API limit. */
export const stepQty = (qty: number, delta: 1 | -1): number => Math.max(0, Math.min(MAX_QTY, qty + delta));

export function setQty(cart: Cart, id: number, qty: number): Cart {
  const { [id]: old, ...rest } = cart;
  return qty > 0 ? { ...rest, [id]: { qty, refused: old?.refused ?? false } } : rest;
}

export const toggleRefused = (cart: Cart, id: number): Cart => (cart[id] ? { ...cart, [id]: { ...cart[id], refused: !cart[id].refused } } : cart);

/** What the shop is ordering: pieces x list price of the lines not refused. The server recomputes it with its own price. */
export function cartTotal(cart: Cart, products: Product[]): number {
  const price = new Map(products.map((p) => [p.id, p.price]));
  return Object.entries(cart).reduce((sum, [id, l]) => sum + (l.refused ? 0 : l.qty * (price.get(Number(id)) ?? 0)), 0);
}

/** The lines the SR reads before sending: pieces, list price and amount (0 when the shop refused the line). */
export function reviewLines(cart: Cart, products: Product[]) {
  return products.filter((p) => cart[p.id]).map((p) => {
    const { qty, refused } = cart[p.id];
    return { id: p.id, name: p.name, qty, price: p.price, amount: refused ? 0 : qty * p.price, refused };
  });
}

export function cartCounts(cart: Cart) {
  const lines = Object.values(cart);
  return { kept: lines.filter((l) => !l.refused).length, refused: lines.filter((l) => l.refused).length };
}

export const toPayload = (cart: Cart, cancel = false) => ({
  lines: Object.entries(cart).map(([id, l]) => ({ product_id: Number(id), qty: l.qty, refused: l.refused })),
  cancel,
});

export const filterProducts = <P extends Product>(products: P[], q: string): P[] => {
  const s = q.trim().toLowerCase();
  return s ? products.filter((p) => p.name.toLowerCase().includes(s)) : products;
};

// The reasons are the list in config/erp.yaml (return_reasons); the server rejects any other.
export const RETURN_REASONS: [string, Key][] = [
  ["damaged", "reasonDamaged"],
  ["expired_or_near_expiry", "reasonExpired"],
  ["no_demand", "reasonNoDemand"],
  ["price_too_high", "reasonPrice"],
  ["competitor_preferred", "reasonCompetitor"],
  ["wrong_item_or_quantity", "reasonWrongItem"],
  ["shop_closed", "reasonShopClosed"],
  ["other", "reasonOther"],
];

export function returnProblem(f: { product_id: number; qty: number; reason: string }): Key | null {
  return f.product_id > 0 && f.qty > 0 && RETURN_REASONS.some(([r]) => r === f.reason) ? null : "returnNeeds";
}

export const shopStatusKey = (s: ShopStatus): Key | null => (s === "open" ? "statusOpen" : s === "ordered" ? "statusOrdered" : s === "no_order" ? "statusNoOrder" : null);

/** What the SR reads after the visit ends: the order (or why there is none), the visit time and the failed-push count. */
export function orderMessage(r: OrderReply, lang: Lang): string {
  const o = r.order;
  const total = money(o?.total ?? 0, lang);
  const main = !o
    ? translate(lang, "noOrderDone")
    : translate(lang, o.status !== "cancelled" ? "orderPlaced" : "orderCancelled", { no: o.order_no, day: o.delivery_day, total });
  const time = r.minutes == null ? "" : " " + translate(lang, "visitTime", { minutes: r.minutes });
  const failed = r.failed ? " " + translate(lang, "failedToday", { count: r.failed_today }) : "";
  return main + time + failed;
}
