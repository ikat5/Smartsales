import type { Me } from "./api";
import type { IconName } from "@/components/Icon";
import type { Key } from "./i18n";

export type Role = Me["role"];
export type NavGroup = "Plan" | "Operate" | "Data";
export type NavItem = {
  href: string;
  label: string;
  tr?: Key; // text in Bangla and English, on the SR and dealer pages
  exact?: boolean; // active on this address only, not on the pages below it
  sales?: boolean; // hidden until the company has loaded sales
  pages?: NavItem[]; // shown as tabs on the pages of this section
  group?: NavGroup; // heading in the sidebar; none = on top, ungrouped
  icon?: IconName;
};

/** Menu of each role that works inside a company. The admin console has its own menu in Shell.tsx. */
export const NAV: Record<Exclude<Role, "admin">, NavItem[]> = {
  company_user: [
    { href: "/company", label: "Dashboard", exact: true, icon: "chart" },
    { href: "/company/forecast", label: "Forecast", group: "Plan", icon: "chart" },
    { href: "/company/hotspots", label: "Hotspots", group: "Plan", icon: "fire" },
    { href: "/company/distribution", label: "Distribution", sales: true, group: "Plan", icon: "truck" },
    { href: "/company/targets", label: "Targets", sales: true, group: "Plan", icon: "users" },
    { href: "/company/routes", label: "Routes", sales: true, group: "Plan", icon: "route" },
    { href: "/company/inventory", label: "Stock", sales: true, group: "Plan", icon: "box" },
    {
      href: "/company/factory", label: "Factory", group: "Operate", icon: "building",
      pages: [{ href: "/company/factory", label: "Production" }, { href: "/company/factory/stock", label: "Company stock" }],
    },
    {
      href: "/company/trade", label: "Trade", group: "Operate", icon: "database",
      pages: [{ href: "/company/trade", label: "Trade" }, { href: "/company/trade/shops", label: "Shops" }],
    },
    {
      href: "/company/field", label: "Field", group: "Operate", icon: "eye",
      pages: [{ href: "/company/field", label: "Markets" }, { href: "/company/field/routes", label: "Field routes" }, { href: "/company/field/salesmen", label: "Salesmen" }, { href: "/company/field/live", label: "Live map" }, { href: "/company/field/visit-time", label: "Visit time" }],
    },
    { href: "/company/upload", label: "Data", group: "Data", icon: "upload" },
    {
      href: "/company/data", label: "Data Management", group: "Data", icon: "database",
      pages: [{ href: "/company/data", label: "Overview" }, { href: "/company/data/products", label: "Products" }, { href: "/company/data/shops", label: "Shops" }, { href: "/company/data/dealers", label: "Dealers" }, { href: "/company/data/salesmen", label: "Salesmen" },
        { href: "/company/data/orders", label: "Order lines" }, { href: "/company/data/conditions", label: "Weather and calendar" }, { href: "/company/data/campaigns", label: "Campaigns" }, { href: "/company/data/quality", label: "Quality" }, { href: "/company/data/weekly", label: "For forecasting" }],
    },
  ],
  production: [{ href: "/production", label: "Production" }],
  // the dealer's other pages (returns, closings, shop accounts, new shops, cash, map) open from Today
  dealer: [{ href: "/dealer", label: "Home", tr: "homeTab", exact: true }, { href: "/dealer/orders", label: "Orders", tr: "orders" }, { href: "/dealer/live", label: "Team", tr: "tabTeam" }, { href: "/dealer/stock", label: "Stock", tr: "tabStock" }, { href: "/dealer/dues", label: "Money", tr: "tabMoney" }, { href: "/dealer/settings", label: "Settings", tr: "meSettings" }],
  sr: [{ href: "/sr", label: "Home", tr: "homeTab", exact: true }, { href: "/sr/shops", label: "Daily work", tr: "dailyWork" }, { href: "/sr/orders", label: "Deliveries", tr: "tabDeliver" }, { href: "/sr/closing", label: "Goods", tr: "tabGoods" }, { href: "/sr/me", label: "Me", tr: "tabMe" }],
  shop: [{ href: "/shop", label: "Home", tr: "homeTab", exact: true }, { href: "/shop/goods", label: "Goods", tr: "goodsTab" }, { href: "/shop/orders", label: "Orders", tr: "orders" }, { href: "/shop/account", label: "Account", tr: "tabAccount" }, { href: "/shop/me", label: "Me", tr: "tabMe" }],
};

const HOME: Record<Role, string> = { admin: "/admin", company_user: "/company", production: "/production", dealer: "/dealer", sr: "/sr", shop: "/shop" };

/** Where each role lands after sign-in. A role this version does not know goes to sign-in, never into another role's area. */
export const homeFor = (me: Pick<Me, "role"> | null) => (me && HOME[me.role]) || "/signin";

export const visible = (items: NavItem[], hasSales: boolean) => items.filter((n) => hasSales || !n.sales);

/** The one item the address belongs to: the longest match, so a tab wins over its section. */
export function activeItem(items: NavItem[], path: string): NavItem | undefined {
  return items
    .filter((n) => path === n.href || (!n.exact && path.startsWith(n.href + "/")))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

/** The menu in sidebar order: ungrouped items first (`title: null`), then each group as it first appears. A group with no visible item is not there. */
export function groupNav(items: NavItem[]): { title: NavGroup | null; items: NavItem[] }[] {
  const out: { title: NavGroup | null; items: NavItem[] }[] = [];
  for (const n of items) {
    const title = n.group ?? null;
    let g = out.find((x) => x.title === title);
    if (!g) out.push((g = { title, items: [] }));
    g.items.push(n);
  }
  return out;
}

export type JumpTarget = { href: string; label: string; group: string; keywords: string };

// Pages with no menu entry of their own; the words are what a manager may type for them.
const JUMP_EXTRA: JumpTarget[] = [
  { href: "/company/trade/cash", label: "Cash book", group: "Trade", keywords: "cash money payment collection dealer" },
  { href: "/company/trade/dealers", label: "Dealers", group: "Trade", keywords: "distributor mobile" },
  { href: "/company/trade/overview", label: "Dealers at a glance", group: "Trade", keywords: "monitoring overdue receivables late waiting low" },
  { href: "/company/trade/prices", label: "Products and prices", group: "Trade", keywords: "change discontinue stop" },
  { href: "/company/trade/receipts", label: "Goods received", group: "Trade", keywords: "difference missing broken lifting" },
  { href: "/company/trade/orders", label: "Orders from dealers", group: "Trade", keywords: "approve challan send buy cartons" },
  { href: "/company/trade/accounts", label: "Dealer accounts", group: "Trade", keywords: "payment receivable owes due invoice credit limit advance bank bkash" },
  { href: "/company/trade/areas", label: "Dealer areas", group: "Trade", keywords: "territory market upazila district assign map" },
  { href: "/company/trade/holidays", label: "Holidays", group: "Trade", keywords: "calendar friday eid weekly closed" },
  { href: "/company/trade/emergencies", label: "Emergencies", group: "Trade", keywords: "breakdown accident vehicle puncture salesman" },
  { href: "/company/trade/missed", label: "Missed shops", group: "Trade", keywords: "route visit salesman moved waiting" },
  { href: "/company/trade/audit", label: "Who did what", group: "Trade", keywords: "audit history log" },
  { href: "/company/trade/lifting", label: "Lifting", group: "Trade", keywords: "delivery stock primary sales" },
  { href: "/company/factory/targets", label: "SR targets", group: "Factory", keywords: "monthly salesman goal" },
  { href: "/company/alerts", label: "Alerts", group: "Field", keywords: "late arrival notification" },
  { href: "/company/weekly", label: "Data update", group: "Data", keywords: "weekly upload sales" },
  { href: "/company/setup", label: "Company and products", group: "Data", keywords: "profile prices" },
  { href: "/company/about", label: "About the data", group: "Data", keywords: "source licence badge" },
];

/** Everything Jump to can open: the visible menu, its tabs and the extra pages. One entry per address; a second name for it becomes a search word. */
export function jumpTargets(items: NavItem[]): JumpTarget[] {
  const out = new Map<string, JumpTarget>();
  const add = (t: JumpTarget) => {
    const old = out.get(t.href);
    if (old) old.keywords += ` ${t.label} ${t.keywords}`;
    else out.set(t.href, { ...t });
  };
  for (const n of items) {
    add({ href: n.href, label: n.label, group: n.group ?? "Overview", keywords: "" });
    for (const p of n.pages ?? []) add({ href: p.href, label: p.label, group: n.label, keywords: "" });
  }
  JUMP_EXTRA.forEach(add);
  return [...out.values()];
}

/** Every typed word must start a word of the label, group or keywords; nothing typed shows everything. */
export function matchJumps(targets: JumpTarget[], query: string): JumpTarget[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return targets.filter((t) => {
    const have = `${t.label} ${t.group} ${t.keywords}`.toLowerCase().split(/[^a-z0-9]+/);
    return words.every((w) => have.some((h) => h.startsWith(w)));
  });
}
