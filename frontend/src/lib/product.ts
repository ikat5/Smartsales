"use client";
import { useSyncExternalStore } from "react";

// One product choice shared by every company page (forecast, hotspots, distribution, targets, routes, stock).
// 0 = all products; negative = an example product, for a company with none yet. Kept in localStorage so it survives page changes and reloads.
const KEY = "smartsales.product";
const EVENT = "smartsales-product";

function read(): number {
  if (typeof window === "undefined") return 0;
  const v = Number(window.localStorage.getItem(KEY));
  return Number.isFinite(v) ? v : 0;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function setProduct(id: number) {
  window.localStorage.setItem(KEY, String(id));
  window.dispatchEvent(new Event(EVENT));
}

export function useProduct(): [number, (id: number) => void] {
  return [useSyncExternalStore(subscribe, read, () => 0), setProduct];
}
