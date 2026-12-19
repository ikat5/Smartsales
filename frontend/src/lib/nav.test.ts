import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NAV, activeItem, homeFor, visible, type Role } from "./nav";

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
    expect(labels).toEqual(["Dashboard", "Forecast", "Hotspots", "Factory", "Trade", "Field", "Data"]);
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
