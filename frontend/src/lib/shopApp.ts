// Rules of the shop owner's screens, apart from the components so they can be tested.
import type { Cart } from "./order";
import type { ShopOrder } from "./shop";

const CART = "sg_cart";
export type Kept = { cart: Cart; key: string | null };
/** The cart stays on the phone until it is sent. `key` makes the same cart sent twice one order. A broken entry is an empty cart. */
export function readCart(text: string | null): Kept {
  try {
    const d = JSON.parse(text ?? "") as Kept;
    const cart = Object.fromEntries(Object.entries(d.cart).filter(([id, l]) => Number(id) > 0 && Number.isInteger(l.qty) && l.qty > 0).map(([id, l]) => [id, { qty: l.qty, refused: false }]));
    return { cart, key: typeof d.key === "string" ? d.key : null };
  } catch { return { cart: {}, key: null }; }
}
export const loadCart = (user: string): Kept => { try { return readCart(localStorage.getItem(`${CART}:${user}`)); } catch { return { cart: {}, key: null }; } };
export const saveCart = (user: string, k: Kept) => { try { localStorage.setItem(`${CART}:${user}`, JSON.stringify(k)); } catch { /* private mode: the cart lives as long as the page */ } };

/** What this shop orders most often comes first; the others keep their order. `often`: how many of them were ordered before. */
export function oftenFirst<P extends { id: number }>(products: P[], orders: Pick<ShopOrder, "status" | "lines">[]): { list: P[]; often: number } {
  const n = new Map<number, number>();
  for (const o of orders) if (o.status !== "cancelled") for (const l of o.lines) n.set(l.product_id, (n.get(l.product_id) ?? 0) + 1);
  const list = products.map((p, i) => ({ p, i })).sort((a, b) => (n.get(b.p.id) ?? 0) - (n.get(a.p.id) ?? 0) || a.i - b.i).map((x) => x.p);
  return { list, often: products.filter((p) => n.has(p.id)).length };
}

export type Track = {
  order: ShopOrder; salesman: { name: string; phone: string | null } | null; before: number | null;
  live: { lon: number; lat: number; at: string } | null; shop: { lon: number; lat: number } | null;
  way: { km: number; minutes: number | null; kind: string; path: [number, number][] } | null;
};
export type Step = { key: "sent" | "accepted" | "way" | "arrived" | "cancelled"; at: string | null; state: "done" | "now" | "left" };
/** Sent, accepted, on the way, arrived. A cancelled order ends after its last real step. */
export function steps(d: Pick<Track, "order" | "before">): Step[] {
  const o = d.order, at = (...s: string[]) => o.events.find((e) => s.includes(e.status))?.ts ?? null, sent = at("requested") ?? o.events[0]?.ts ?? null, ok = at("placed");
  const first: Step = { key: "sent", at: sent, state: "done" };
  if (o.status === "cancelled") return [first, ...(ok ? [{ key: "accepted", at: ok, state: "done" } as Step] : []), { key: "cancelled", at: at("cancelled"), state: "now" }];
  const came = o.status === "delivered" || (o.status === "part_delivered" && !o.rest_open), accepted = o.status !== "requested";
  return [first, { key: "accepted", at: ok, state: accepted ? "done" : "now" }, { key: "way", at: null, state: came ? "done" : d.before !== null ? "now" : "left" },
    { key: "arrived", at: came ? at("delivered", "part_delivered", "rest_closed") : null, state: came ? "done" : "left" }];
}
export const isOpenOrder = (o: Pick<ShopOrder, "status" | "rest_open">) => o.status === "requested" || o.status === "placed" || !!o.rest_open;
