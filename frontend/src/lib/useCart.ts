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
