import type { Group } from "./report";

export type TradeReport = { name: string; title: string; intro: string; group: Group | null };

/** Reports of /trade/reports/<name>. `group`: the grouping shown first; null = the report has one fixed grouping. */
export const TRADE_REPORTS: TradeReport[] = [
  { name: "sr-orders", title: "SR orders", group: "person", intro: "Order value of each SR and the market they visit. An SR without an order shows 0. Shows today unless you pick other dates." },
  { name: "products-ordered", title: "Most-ordered products", group: "overall", intro: "Products by pieces ordered, highest first. Shows today unless you pick other dates." },
  { name: "top-sellers", title: "Top sellers by route", group: null, intro: "The first, second and third product of every route, by pieces ordered. Cancelled orders do not count." },
  { name: "failed-pushes", title: "Failed pushes", group: "overall", intro: "Products SRs tried to sell and shops refused, with the number of different shops that refused each one." },
];

export const tradeReport = (name: string) => TRADE_REPORTS.find((r) => r.name === name);
