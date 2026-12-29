"use client";
import { useCallback, useEffect, useState } from "react";
import type { Cart } from "./order";
import { loadCart, saveCart, type Kept } from "./shopApp";

/** The cart of this user, kept on the phone. `keyFor` gives one key per cart, so a retry makes no second order. */
export function useCart(user: string) {
  const [k, setK] = useState<Kept | null>(null); // null until the phone's copy is read
  useEffect(() => setK(loadCart(user)), [user]);
  const put = useCallback((next: Kept) => { setK(next); saveCart(user, next); }, [user]);
  return {
    ready: k !== null, cart: k?.cart ?? {},
    change: (cart: Cart) => put({ cart, key: null }),
    keyFor: () => { const key = k?.key ?? crypto.randomUUID(); if (k && !k.key) put({ ...k, key }); return key; },
  };
}

/** The dealer's cart of cartons for the company, the same on the order page and the buy page. */
export function useBuyCart(user: string) {
  const c = useCart(`buy-${user}`);
  return {
    ready: c.ready, keyFor: c.keyFor, qty: Object.fromEntries(Object.entries(c.cart).map(([id, l]) => [id, l.qty])) as Record<number, number>,
    change: (qty: Record<number, number>) => c.change(Object.fromEntries(Object.entries(qty).filter(([, n]) => n > 0).map(([id, n]) => [id, { qty: n, refused: false }]))),
  };
}
