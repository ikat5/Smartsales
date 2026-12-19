"use client";
import { useSyncExternalStore } from "react";

// Bangla and English text for the SR and dealer pages only (plan section 2); management pages stay English.
// Bangla is the default. The choice is kept in localStorage.
export const en = {
  signOut: "Sign out",
  language: "Language",
  roleDealer: "Dealer",
  roleSr: "Sales representative",
  orders: "Orders",
  map: "Map",
  today: "Today",
  ordersEmpty: "No orders yet",
  ordersEmptyText: "Shop orders to deliver will show here.",
  mapEmpty: "No markets yet",
  mapEmptyText: "Your markets and their shops will show here.",
  todayEmpty: "No market for today yet",
  todayEmptyText: "Your market, its routes and shops will show here.",
};
export type Key = keyof typeof en;

export const bn: Record<Key, string> = {
  signOut: "সাইন আউট",
  language: "ভাষা",
  roleDealer: "ডিলার",
  roleSr: "বিক্রয় প্রতিনিধি",
  orders: "অর্ডার",
  map: "ম্যাপ",
  today: "আজ",
  ordersEmpty: "এখনো কোনো অর্ডার নেই",
  ordersEmptyText: "যেসব দোকানের অর্ডার পৌঁছে দিতে হবে, সেগুলো এখানে দেখা যাবে।",
  mapEmpty: "এখনো কোনো মার্কেট নেই",
  mapEmptyText: "আপনার মার্কেট ও সেখানকার দোকানগুলো এখানে দেখা যাবে।",
  todayEmpty: "আজকের মার্কেট এখনো ঠিক হয়নি",
  todayEmptyText: "আপনার মার্কেট, রুট ও দোকানগুলো এখানে দেখা যাবে।",
};

export type Lang = "bn" | "en";
const TEXT: Record<Lang, Record<Key, string>> = { bn, en };
const KEY = "ss_lang";
const EVENT = "ss-lang";

export const readLang = (): Lang => (typeof window !== "undefined" && window.localStorage.getItem(KEY) === "en" ? "en" : "bn");

/** Text of `key`; `{name}` in it is replaced by vars.name. */
export function translate(lang: Lang, key: Key, vars: Record<string, string | number> = {}): string {
  return TEXT[lang][key].replace(/\{(\w+)\}/g, (whole, name) => String(vars[name] ?? whole));
}

export function setLang(lang: Lang) {
  window.localStorage.setItem(KEY, lang);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** const { t, lang } = useLang(); t("orders") */
export function useLang() {
  const lang = useSyncExternalStore<Lang>(subscribe, readLang, () => "bn");
  return { lang, t: (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars) };
}
