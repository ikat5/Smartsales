import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NAV, activeItem, groupNav, homeFor, jumpTargets, matchJumps, visible, type Role } from "./nav";

const ROLES: Role[] = ["admin", "company_user", "production", "dealer", "sr"];

describe("homeFor", () => {
  it("gives every role its own area", () => {
    expect(ROLES.map((role) => homeFor({ role }))).toEqual(["/admin", "/company", "/production", "/dealer", "/sr"]);
  });
  it("sends nobody, or an unknown role, to sign-in", () => {
    expect(homeFor(null)).toBe("/signin");
    expect(homeFor({ role: "owner" as Role })).toBe("/signin");
  });
});

describe("visible", () => {
  it("hides the pages that need sales, and only those", () => {
    const labels = visible(NAV.company_user, false).map((n) => n.label);
    expect(labels).toEqual(["Dashboard", "Forecast", "Hotspots", "Factory", "Trade", "Field", "Data", "Data Management"]);
    expect(visible(NAV.company_user, true)).toHaveLength(NAV.company_user.length);
  });
});

describe("activeItem", () => {
  const at = (path: string) => activeItem(NAV.company_user, path)?.label;
  it("marks the section, not the dashboard", () => {
    expect(at("/company")).toBe("Dashboard");
    expect(at("/company/trade")).toBe("Trade");
    expect(at("/company/field/live")).toBe("Field");
    expect(at("/company/weekly")).toBeUndefined(); // a page without a menu entry
  });
  it("does not match a longer word", () => {
    expect(activeItem([{ href: "/sr", label: "Today" }], "/sremote")).toBeUndefined();
  });
  it("marks the tab inside a section", () => {
    const pages = NAV.company_user.find((n) => n.label === "Field")!.pages!;
    expect(activeItem(pages, "/company/field/routes")?.label).toBe("Field routes");
    expect(activeItem(pages, "/company/field")?.label).toBe("Markets");
  });
});

it("every menu entry opens a page that exists", () => {
  const items = Object.values(NAV).flat().flatMap((n) => [n, ...(n.pages ?? [])]);
  const missing = items.filter((n) => !existsSync(new URL(`../app${n.href}/page.tsx`, import.meta.url)));
  expect(missing).toEqual([]);
});

// The menu as it was before the grouping: every href and label must survive.
const TODAYS_MENU = [
  ["/company", "Dashboard"], ["/company/forecast", "Forecast"], ["/company/hotspots", "Hotspots"], ["/company/distribution", "Distribution"], ["/company/targets", "Targets"],
  ["/company/routes", "Routes"], ["/company/inventory", "Stock"], ["/company/factory", "Factory"], ["/company/trade", "Trade"], ["/company/field", "Field"], ["/company/upload", "Data"],
  ["/company/data", "Data Management"],
];

describe("groupNav", () => {
  const groups = groupNav(NAV.company_user);
  it("keeps every href and label, each in exactly one group", () => {
    const flat = groups.flatMap((g) => g.items);
    expect(flat.map((n) => [n.href, n.label])).toEqual(TODAYS_MENU);
    expect(new Set(flat.map((n) => n.href)).size).toBe(flat.length);
  });
  it("puts the dashboard on top, then Plan, Operate and Data", () => {
    expect(groups.map((g) => g.title)).toEqual([null, "Plan", "Operate", "Data"]);
    expect(groups[1].items.map((n) => n.label)).toEqual(["Forecast", "Hotspots", "Distribution", "Targets", "Routes", "Stock"]);
    expect(groups[2].items.map((n) => n.label)).toEqual(["Factory", "Trade", "Field"]);
  });
  it("drops a group whose items are all hidden", () => {
    expect(groupNav(NAV.company_user.filter((n) => n.group !== "Plan")).map((g) => g.title)).toEqual([null, "Operate", "Data"]);
    expect(groupNav([{ href: "/x", label: "X" }])).toEqual([{ title: null, items: [{ href: "/x", label: "X" }] }]);
    expect(groupNav([])).toEqual([]);
  });
  it("gives every grouped item an icon", () => {
    expect(NAV.company_user.filter((n) => n.group).filter((n) => !n.icon)).toEqual([]);
  });
});

describe("jump to", () => {
  const all = jumpTargets(NAV.company_user);
  const hrefs = (q: string) => matchJumps(all, q).map((t) => t.href);
  it("reaches every menu entry, its tabs and the pages that have no menu entry", () => {
    const wanted = Object.values(NAV.company_user).flatMap((n) => [n.href, ...(n.pages ?? []).map((p) => p.href)]);
    expect(wanted.filter((h) => !all.some((t) => t.href === h))).toEqual([]);
    expect(hrefs("")).toEqual(all.map((t) => t.href)); // nothing typed: everything
    expect(all.map((t) => t.href)).toContain("/company/weekly");
  });
  it('finds the cash book by "cash" and by "money"', () => {
    expect(hrefs("cash")).toContain("/company/trade/cash");
    expect(hrefs("money")).toContain("/company/trade/cash");
    expect(hrefs("MONEY ")).toContain("/company/trade/cash");
  });
  it("matches every typed word, in any order", () => {
    expect(hrefs("live map")).toEqual(["/company/field/live"]);
    expect(hrefs("map live")).toEqual(["/company/field/live"]);
  });
  it("finds nothing for a nonsense word", () => {
    expect(hrefs("qzxv")).toEqual([]);
  });
  it("leaves out the pages that need sales while the company has none", () => {
    expect(jumpTargets(visible(NAV.company_user, false)).some((t) => t.href === "/company/targets")).toBe(false);
  });
});
