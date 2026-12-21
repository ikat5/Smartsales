import { describe, expect, it } from "vitest";
import { buildCommands, matchCommands, shouldOpenPalette } from "./commands";
import { NAV, jumpTargets } from "./nav";

const targets = jumpTargets(NAV.company_user);
const build = (theme: "dark" | "light", dataUpdate = true) => buildCommands(targets, theme, { dataUpdate });
const labels = (q: string, theme: "dark" | "light" = "dark") => matchCommands(build(theme), q).map((c) => c.label);

describe("buildCommands", () => {
  it("puts the theme action first, naming the other theme", () => {
    expect(build("dark")[0].label).toBe("Switch to light theme");
    expect(build("light")[0].label).toBe("Switch to dark theme");
  });
  it("leaves out Data update when it is off", () => {
    expect(build("dark", false).some((c) => c.id === "data-update")).toBe(false);
    expect(build("dark").some((c) => c.id === "data-update")).toBe(true);
  });
  it("lists Alerts and Data update once, as actions", () => {
    expect(build("dark").filter((c) => c.label === "Alerts" || c.label === "Data update")).toHaveLength(2);
  });
});

describe("matchCommands", () => {
  it("returns everything for an empty query", () => {
    expect(matchCommands(build("dark"), "  ")).toHaveLength(build("dark").length);
  });
  it("finds the theme action by 'dark' when the theme is light", () => {
    expect(labels("dark", "light")).toContain("Switch to dark theme");
  });
  it("finds Sign out, the stock page, and nothing for nonsense", () => {
    expect(labels("sign")).toContain("Sign out");
    expect(matchCommands(build("dark"), "stock").some((c) => c.kind === "page" && c.href.includes("stock"))).toBe(true);
    expect(labels("qzxv")).toEqual([]);
  });
  it("puts actions before pages", () => {
    const kinds = matchCommands(build("dark"), "").map((c) => c.kind);
    expect(kinds.lastIndexOf("action")).toBeLessThan(kinds.indexOf("page"));
  });
});

describe("shouldOpenPalette", () => {
  const e = (o: object) => ({ key: "k", ctrlKey: false, metaKey: false, target: { tagName: "DIV" }, ...o });
  it("opens on Ctrl+K and Meta+K", () => {
    expect(shouldOpenPalette(e({ ctrlKey: true }))).toBe(true);
    expect(shouldOpenPalette(e({ metaKey: true, key: "K" }))).toBe(true);
  });
  it("ignores a field, a bare K and other keys", () => {
    expect(shouldOpenPalette(e({ ctrlKey: true, target: { tagName: "INPUT" } }))).toBe(false);
    expect(shouldOpenPalette(e({}))).toBe(false);
    expect(shouldOpenPalette(e({ ctrlKey: true, key: "j" }))).toBe(false);
  });
});
