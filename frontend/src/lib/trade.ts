import type { GroupOption } from "./report";

export type TradeReport = { name: string; title: string; intro: string; group: string | null; groups?: GroupOption[]; totals?: boolean };

export const PRIMARY_SECONDARY_GROUPS: GroupOption[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "product", label: "Product" },
  { value: "dealer", label: "Dealer" },
  { value: "overall", label: "Overall" },
];

export const RETURNS_GROUPS: GroupOption[] = [
  { value: "reason", label: "Reason" },
  { value: "shop", label: "Shop" },
  { value: "product", label: "Product" },
  { value: "person", label: "Person (SR / Dealer)" },
  { value: "area", label: "Area (market / upazila)" },
  { value: "region", label: "Region (district)" },
  { value: "overall", label: "Overall" },
];

/** Reports of /trade/reports/<name>. `group`: the grouping shown first; null = the report has one fixed grouping.
 * `totals`: every number column adds up across rows (no ranks, no distinct counts), so the table gets a Total row. */
export const TRADE_REPORTS: TradeReport[] = [
  { name: "sr-orders", totals: true, title: "SR orders", group: "person", intro: "Order value of each SR and the market they visit. An SR without an order shows 0. Shows today unless you pick other dates." },
  { name: "products-ordered", title: "Most-ordered products", group: "overall", intro: "Products by pieces ordered, highest first. Shows today unless you pick other dates." },
  { name: "top-sellers", title: "Top sellers by route", group: null, intro: "The first, second and third product of every route, by pieces ordered. Cancelled orders do not count." },
  { name: "failed-pushes", title: "Failed pushes", group: "overall", intro: "Products SRs tried to sell and shops refused, with the number of different shops that refused each one." },
  { name: "dealer-lifting", totals: true, title: "Dealer lifting", group: null, intro: "Cartons and value each dealer lifted, product by product and day by day. Shows today unless you pick other dates." },
  { name: "daily-trade", title: "Daily cash and delivery", group: null, intro: "Per day: dealers who lifted, cartons delivered, total sales, cash in and cash out. Shows the last 7 days unless you pick other dates." },
  { name: "primary-vs-secondary", totals: true, title: "Primary vs secondary sales", group: "day", groups: PRIMARY_SECONDARY_GROUPS, intro: "Company-to-dealer liftings next to dealer-to-shop delivered sales, with gap and sell-through percentage." },
  { name: "returns", totals: true, title: "Returns", group: "reason", groups: RETURNS_GROUPS, intro: "Products returned or refused at delivery, by reason, shop, product, person, area or region." },
];

export const tradeReport = (name: string) => TRADE_REPORTS.find((r) => r.name === name);
