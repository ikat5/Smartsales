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
  locChecking: "Checking location permission",
  locAskTitle: "Allow your location to continue",
  locAskText: "SmartSales needs your location to check you in at the market. It is shared only during working hours.",
  locAllow: "Allow location",
  locBlockedTitle: "Location is turned off",
  locBlockedText: "Check-in, orders and everything else stay locked until location is on again.",
  locAndroid: "Android: tap the lock icon beside the address, then Permissions, then Location, then Allow. Come back to this page.",
  locIphone: "iPhone: Settings, then Privacy & Security, then Location Services, then your browser, then While Using the App.",
  locUnsupported: "This browser cannot share location. Open the page in Chrome or Safari on your phone.",
  locRetry: "I turned it on",
  checkIn: "Check in",
  checkingIn: "Checking in…",
  todayMarket: "Today's market: {market}",
  ciOnTime: "Checked in at {market}, on time.",
  ciLate: "Checked in at {market}, late (work starts {start}).",
  ciTooFar: "Not at the starting point. You are {distance} m from {market}; come within {radius} m and try again.",
  ciAlready: "You already checked in today at {time}: {status}.",
  trackWaiting: "Sharing your location with your manager while this page is open…",
  trackOn: "Your location is shared with your manager while this page is open. Last sent {time}.",
  trackOutside: "Outside working hours: your location is not stored.",
  trackFail: "Could not send your location. Keep this page open; it will try again.",
  ciOnTimeWord: "on time",
  ciLateWord: "late",
  geoUnavailable: "Could not find your location. Move to open sky and try again.",
  geoTimeout: "Finding your location took too long. Try again.",
  loadError: "Could not load today's plan.",
  retry: "Try again",
  loading: "Loading",
  area: "Area",
  phone: "Phone",
  address: "Address",
  dealerNotLinked: "Your login is not linked to a dealer. Ask your company to fix it.",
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
  locChecking: "লোকেশনের অনুমতি দেখা হচ্ছে",
  locAskTitle: "চালিয়ে যেতে লোকেশন চালু করুন",
  locAskText: "মার্কেটে আপনার হাজিরা নিতে স্মার্টসেলসের লোকেশন লাগে। লোকেশন শুধু কাজের সময় শেয়ার হয়।",
  locAllow: "লোকেশনের অনুমতি দিন",
  locBlockedTitle: "লোকেশন বন্ধ আছে",
  locBlockedText: "লোকেশন আবার চালু না হওয়া পর্যন্ত হাজিরা, অর্ডারসহ সবকিছু বন্ধ থাকবে।",
  locAndroid: "অ্যান্ড্রয়েড: ঠিকানার পাশের তালার চিহ্নে ট্যাপ করুন, তারপর পারমিশন, লোকেশন, অনুমতি দিন। তারপর এই পেজে ফিরে আসুন।",
  locIphone: "আইফোন: সেটিংস, প্রাইভেসি ও সিকিউরিটি, লোকেশন সার্ভিসেস, আপনার ব্রাউজার, তারপর “অ্যাপ ব্যবহারের সময়” বেছে নিন।",
  locUnsupported: "এই ব্রাউজার লোকেশন শেয়ার করতে পারে না। ফোনের ক্রোম বা সাফারিতে পেজটি খুলুন।",
  locRetry: "আমি চালু করেছি",
  checkIn: "হাজিরা দিন",
  checkingIn: "হাজিরা দেওয়া হচ্ছে…",
  todayMarket: "আজকের মার্কেট: {market}",
  ciOnTime: "{market}-এ সময়মতো হাজিরা হয়েছে।",
  ciLate: "{market}-এ হাজিরা হয়েছে, কিন্তু দেরিতে (কাজ শুরু {start})।",
  ciTooFar: "শুরুর জায়গায় নেই। আপনি {market} থেকে {distance} মিটার দূরে; {radius} মিটারের মধ্যে এসে আবার চেষ্টা করুন।",
  ciAlready: "আজ {time}-এ আপনার হাজিরা হয়ে গেছে: {status}।",
  trackWaiting: "এই পেজ খোলা থাকলে আপনার অবস্থান ম্যানেজারকে পাঠানো হয়…",
  trackOn: "এই পেজ খোলা থাকলে আপনার অবস্থান ম্যানেজারকে পাঠানো হয়। শেষ পাঠানো {time}।",
  trackOutside: "কাজের সময়ের বাইরে আপনার অবস্থান সংরক্ষণ করা হয় না।",
  trackFail: "অবস্থান পাঠানো যায়নি। পেজটি খোলা রাখুন, আবার চেষ্টা করা হবে।",
  ciOnTimeWord: "সময়মতো",
  ciLateWord: "দেরিতে",
  geoUnavailable: "আপনার লোকেশন পাওয়া যায়নি। খোলা জায়গায় গিয়ে আবার চেষ্টা করুন।",
  geoTimeout: "লোকেশন পেতে অনেক সময় লাগছে। আবার চেষ্টা করুন।",
  loadError: "আজকের পরিকল্পনা আনা যায়নি।",
  retry: "আবার চেষ্টা করুন",
  loading: "লোড হচ্ছে",
  area: "এলাকা",
  phone: "ফোন",
  address: "ঠিকানা",
  dealerNotLinked: "আপনার লগইন কোনো ডিলারের সাথে যুক্ত নয়। কোম্পানিকে জানান।",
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
