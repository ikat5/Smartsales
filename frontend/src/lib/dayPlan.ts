import { type Key, type Lang, translate } from "./i18n";
import { digits } from "./order";

// The dealer's daily plan. The server suggests and stores it; the page keeps a draft: salesman -> market and shops.
export type Reason = { code: string; days?: number };
export type PlanShop = {
  id: number; name: string; phone: string | null; market_id: number; market: string; owed: number; promised_day: string | null; reasons: Reason[]; visited: boolean;
  picture?: string | null; lon?: number | null; lat?: number | null; moved_from?: string | null; missed_days?: number; added_min?: number | null;
};
export type PlanMarket = { id: number; name: string; closed_days: number[]; haat_days: number[]; ready: boolean };
export type DayPlan = {
  asks?: import("./dealerApp").Ask[];
  open?: boolean; opens_at?: string | null; // a later day opens the evening before
  day: string; status: "suggested" | "auto" | "confirmed"; auto_at: string | null; markets: PlanMarket[];
  salesmen: { id: number; name: string; checked_in: boolean; leave?: string | null; market_id: number | null; shops: PlanShop[] }[]; rest: PlanShop[];
};
export type Draft = Record<number, { market_id: number; shops: number[] }>; // a salesman who is missing has a day off

const WHY: Record<string, Key> = {
  promise_today: "whyPromiseToday", promise_late: "whyPromiseLate", owes: "whyOwes", goods_arrive: "whyGoods", missed: "whyMissed", visit_due: "whyVisit",
  never_visited: "whyNever", order_due: "whyOrder", followup: "whyFollowup", haat_tomorrow: "whyHaat",
};
/** The reason in words; null for one this version does not know. */
export const reasonText = (r: Reason, lang: Lang): string | null => (WHY[r.code] ? digits(translate(lang, WHY[r.code], { n: r.days ?? "" }), lang) : null);

export const toDraft = (p: DayPlan): Draft =>
  Object.fromEntries(p.salesmen.flatMap((m) => (m.market_id ? [[m.id, { market_id: m.market_id, shops: m.shops.map((s) => s.id) }]] : [])));

export const allShops = (p: DayPlan): Map<number, PlanShop> => new Map([...p.salesmen.flatMap((m) => m.shops), ...p.rest].map((s) => [s.id, s]));

/** Shops on no list, in the server's order (most urgent first); a shop that was just taken off comes first. */
export function restOf(p: DayPlan, d: Draft): PlanShop[] {
  const on = new Set(Object.values(d).flatMap((x) => x.shops));
  return [...allShops(p).values()].filter((s) => !on.has(s.id));
}

export const takeOff = (d: Draft, sid: number, shop: number): Draft => ({ ...d, [sid]: { ...d[sid], shops: d[sid].shops.filter((i) => i !== shop) } });

/** Give a shop to a salesman. One who was off starts in the shop's own market. */
export const give = (d: Draft, sid: number, shop: PlanShop): Draft => ({
  ...d, [sid]: d[sid] ? { ...d[sid], shops: [...d[sid].shops, shop.id] } : { market_id: shop.market_id, shops: [shop.id] },
});

/** Another market: its free shops replace the list. 0 is a day off. */
export function setMarket(p: DayPlan, d: Draft, sid: number, market: number): Draft {
  const others = Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== sid)) as Draft;
  return market ? { ...others, [sid]: { market_id: market, shops: restOf(p, others).filter((s) => s.market_id === market).map((s) => s.id) } } : others;
}

/** A salesman stays at home: the shops go back to the free ones. Working again gives back the suggested shops that are still free. */
export function works(p: DayPlan, d: Draft, sid: number, on: boolean): Draft {
  if (!on) return setMarket(p, d, sid, 0);
  const own = toDraft(p)[sid];
  if (!own) { const first = p.markets.find((k) => k.ready); return first ? setMarket(p, d, sid, first.id) : d; }
  const free = new Set(restOf(p, d).map((s) => s.id));
  return { ...d, [sid]: { ...own, shops: own.shops.filter((i) => free.has(i)) } };
}

const MUST = new Set(["promise_today", "promise_late", "owes", "goods_arrive", "missed", "followup"]);
/** Shops with goods, money or a promise waiting that no salesman has. The dealer sees them before publishing. */
export const uncovered = (p: DayPlan, d: Draft): PlanShop[] => restOf(p, d).filter((s) => s.owed > 0 || s.reasons.some((r) => MUST.has(r.code)));

export type FreeView = "all" | "goods" | "owes" | "day";
/** The free shops that fit the words, the market and the choice. `due` knows the next delivery and the pieces to bring. */
export function pickFree(shops: PlanShop[], text: string, market: number, view: FreeView, day: string, due: Map<number, { pending: number; next_delivery: string | null }>): PlanShop[] {
  const find = text.trim().toLowerCase();
  return shops.filter((s) => {
    const x = due.get(s.id);
    return `${s.name} ${s.market}`.toLowerCase().includes(find) && (!market || s.market_id === market)
      && (view === "all" || (view === "goods" ? (x?.pending ?? 0) > 0 || s.reasons.some((r) => r.code === "goods_arrive") : view === "owes" ? s.owed > 0 : !!x?.next_delivery && x.next_delivery <= day));
  });
}

export const toPlanPayload = (day: string, d: Draft) => ({
  day, salesmen: Object.entries(d).filter(([, x]) => x.shops.length > 0).map(([id, x]) => ({ salesman_id: Number(id), market_id: x.market_id, shop_ids: x.shops })),
});

export const flip = (days: number[], n: number): number[] => (days.includes(n) ? days.filter((x) => x !== n) : [...days, n].sort());

/** Short name of a weekday, Monday = 0. */
export const weekday = (n: number, lang: Lang) => new Date(Date.UTC(2024, 0, 1 + n)).toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { weekday: "short", timeZone: "UTC" });

/** What is wrong with a payment before it is sent, or null. */
export function paymentProblem(f: { paid: number; older: number; day: string; advance?: boolean }, owed: number): "payNothing" | "payTooMuch" | null {
  if (!f.paid && !f.older && !f.day) return "payNothing";
  return f.paid > Math.max(owed, 0) + f.older && !f.advance ? "payTooMuch" : null;
}
