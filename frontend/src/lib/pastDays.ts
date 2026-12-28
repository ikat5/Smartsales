// Past days as the graphs of the three apps show them.
import type { Lang } from "./i18n";

export type WorkDay = { day: string; planned: number; visited: number; orders: number; sold: number; collected: number };
export type DayDetail = {
  day: string;
  visits: { id: number; shop_id: number; shop: string; at: string; left_at: string | null; productive: boolean; outcome: string | null }[];
  orders: { id: number; order_no: string; shop_id: number; shop: string; status: "requested" | "placed" | "delivered" | "part_delivered" | "cancelled"; visited: boolean; total: number; items: { name: string; qty: number }[] }[];
  missed: { id: number; name: string; reason: string | null }[];
};
export type Bar = { key: string; label: string; title: string; value: number; text: string };

const local = (day: string, lang: Lang, o: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { ...o, timeZone: "UTC" });
/** Under a bar: "Mon" and "28", or "28" and "Dec". */
export const barDay = (day: string, lang: Lang) => ({ week: local(day, lang, { weekday: "short" }), date: local(day, lang, { day: "numeric" }), month: local(day, lang, { month: "short" }) });

/** The day `n` days before `day`. */
export const daysBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
/** Seven of the days, `back` weeks before the newest ones. */
export const weekOf = <T,>(days: T[], back: number): T[] => days.slice(Math.max(0, days.length - 7 * (back + 1)), days.length - 7 * back);
export const sumOf = (days: WorkDay[], k: "visited" | "orders" | "sold" | "collected") => days.reduce((s, d) => s + d[k], 0);
/** How high a bar is, in percent; something that is not zero stays visible. */
export const barHeight = (v: number, top: number) => (v <= 0 || top <= 0 ? 0 : Math.max(4, Math.round((100 * v) / top)));

/** "Soap × 3, Tea × 2 +1" */
export function goodsText(items: { name: string; qty: number }[] | undefined, most = 3): string {
  if (!items?.length) return "";
  return items.slice(0, most).map((i) => `${i.name} × ${i.qty}`).join(", ") + (items.length > most ? ` +${items.length - most}` : "");
}

export type FoundShop = { id: number; name: string; phone: string | null; owner_name: string | null; closed: boolean; market: string; owed: number | null; credit_limit: number | null };
/** Every word must be in the name, the owner, the market or the phone. */
export function findShops(shops: FoundShop[], text: string): FoundShop[] {
  const words = text.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))).toLowerCase().split(/\s+/).filter(Boolean);
  return shops.filter((s) => { const all = [s.name, s.owner_name, s.market, s.phone].join(" ").toLowerCase(); return words.every((w) => all.includes(w)); });
}
