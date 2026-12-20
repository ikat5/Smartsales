import type { Me } from "./api";
import type { Key } from "./i18n";

export type Role = Me["role"];
export type NavItem = {
  href: string;
  label: string;
  tr?: Key; // text in Bangla and English, on the SR and dealer pages
  exact?: boolean; // active on this address only, not on the pages below it
  sales?: boolean; // hidden until the company has loaded sales
  pages?: NavItem[]; // shown as tabs on the pages of this section
};

/** Menu of each role that works inside a company. The admin console has its own menu in Shell.tsx. */
export const NAV: Record<Exclude<Role, "admin">, NavItem[]> = {
  company_user: [
    { href: "/company", label: "Dashboard", exact: true },
    { href: "/company/forecast", label: "Forecast" },
    { href: "/company/hotspots", label: "Hotspots" },
    { href: "/company/distribution", label: "Distribution", sales: true },
    { href: "/company/targets", label: "Targets", sales: true },
    { href: "/company/routes", label: "Routes", sales: true },
    { href: "/company/inventory", label: "Stock", sales: true },
    {
      href: "/company/factory", label: "Factory",
      pages: [{ href: "/company/factory", label: "Production" }, { href: "/company/factory/stock", label: "Company stock" }],
    },
    { href: "/company/trade", label: "Trade" },
    {
      href: "/company/field", label: "Field",
      pages: [{ href: "/company/field", label: "Markets" }, { href: "/company/field/routes", label: "Field routes" }, { href: "/company/field/salesmen", label: "Salesmen" }, { href: "/company/field/live", label: "Live map" }, { href: "/company/field/attendance", label: "Attendance" }, { href: "/company/field/breaches", label: "Left the market" }, { href: "/company/field/visit-time", label: "Visit time" }],
    },
    { href: "/company/upload", label: "Data" },
  ],
  production: [{ href: "/production", label: "Production" }],
  dealer: [{ href: "/dealer", label: "Orders", tr: "orders" }, { href: "/dealer/cash", label: "Cash book", tr: "cashBook" }, { href: "/dealer/map", label: "Map", tr: "map" }],
  sr: [{ href: "/sr", label: "Today", tr: "today" }, { href: "/sr/shops", label: "Shops", tr: "shops" }],
};

const HOME: Record<Role, string> = { admin: "/admin", company_user: "/company", production: "/production", dealer: "/dealer", sr: "/sr" };

/** Where each role lands after sign-in. A role this version does not know goes to sign-in, never into another role's area. */
export const homeFor = (me: Pick<Me, "role"> | null) => (me && HOME[me.role]) || "/signin";

export const visible = (items: NavItem[], hasSales: boolean) => items.filter((n) => hasSales || !n.sales);

/** The one item the address belongs to: the longest match, so a tab wins over its section. */
export function activeItem(items: NavItem[], path: string): NavItem | undefined {
  return items
    .filter((n) => path === n.href || (!n.exact && path.startsWith(n.href + "/")))
    .sort((a, b) => b.href.length - a.href.length)[0];
}
