import { translate, type Key, type Lang } from "./i18n";

// Orders are in pieces. The server decides every price and time; the phone sends only product, pieces and "refused".
export type Product = { id: number; name: string; price: number; case_size: number | null };
export type Cart = Record<number, { qty: number; refused: boolean }>;
export type ShopStatus = "open" | "ordered" | "no_order" | null;
export type Plan = {
  market: { id: number; name: string } | null;
  routes: { id: number; name: string; shops: { id: number; name: string | null; owner_name: string | null; seq: number; visit_id: number | null; status: ShopStatus }[] }[];
};
export type OrderReply = {
  visit_id: number;
  minutes: number | null;
  failed: number;
  failed_today: number;
  order: { id: number; order_no: string; status: "placed" | "cancelled"; delivery_day: string; total: number; lines: number } | null;
};

const MAX_QTY = 100_000; // same limit as the API

/** Whole pieces only; anything else (empty, a minus, a decimal point, letters) is 0 so a typo never becomes a big order. */
export const parseQty = (text: string): number => (/^\s*\d+\s*$/.test(text) ? Math.min(Number(text), MAX_QTY) : 0);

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

export function cartCounts(cart: Cart) {
  const lines = Object.values(cart);
  return { kept: lines.filter((l) => !l.refused).length, refused: lines.filter((l) => l.refused).length };
}

export const toPayload = (cart: Cart, cancel = false) => ({
  lines: Object.entries(cart).map(([id, l]) => ({ product_id: Number(id), qty: l.qty, refused: l.refused })),
  cancel,
});

export const filterProducts = (products: Product[], q: string) => {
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
  const total = "৳" + Math.round(o?.total ?? 0);
  const main = !o
    ? translate(lang, "noOrderDone")
    : translate(lang, o.status === "placed" ? "orderPlaced" : "orderCancelled", { no: o.order_no, day: o.delivery_day, total });
  const time = r.minutes == null ? "" : " " + translate(lang, "visitTime", { minutes: r.minutes });
  const failed = r.failed ? " " + translate(lang, "failedToday", { count: r.failed_today }) : "";
  return main + time + failed;
}
