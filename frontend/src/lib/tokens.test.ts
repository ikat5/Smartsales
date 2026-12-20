import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast } from "./contrast";

const VAR_HEX = /--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g;

function parseHexVars(css: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const [, name, hex] of css.matchAll(VAR_HEX)) {
    vars.set(name, hex);
  }
  return vars;
}

const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const darkMatch = css.match(/\.dark\s*\{([^}]*)\}/);
const darkOnly = parseHexVars(darkMatch?.[1] ?? "");
const light = parseHexVars(css.replace(/\.dark\s*\{[^}]*\}/, ""));
const dark = new Map([...light, ...darkOnly]);

const BOTH_THEME_PAIRS: readonly [string, string][] = [
  ["sg-ink", "sg-surface"],
  ["sg-ink", "sg-canvas"],
  ["sg-ink-2", "sg-surface"],
  ["sg-ink-2", "sg-subtle"],
  ["sg-ink-3", "sg-surface"],
  ["sg-ink-3", "sg-canvas"],
  ["sg-on-action", "sg-action"],
  ["color-slate-900", "color-white"],
  ["color-slate-600", "color-white"],
  ["color-slate-600", "color-slate-50"],
  ["color-slate-500", "color-white"],
  ["color-brand-800", "color-brand-50"],
  ["color-brand-700", "color-white"],
  ["color-good-700", "color-good-50"],
  ["color-watch-700", "color-watch-50"],
  ["color-problem-700", "color-problem-50"],
  ["color-info-700", "color-info-50"],
];

const DARK_ONLY_PAIRS: readonly [string, string][] = [
  ["color-emerald-800", "color-emerald-50"],
  ["color-amber-700", "color-amber-50"],
  ["color-rose-700", "color-white"],
  ["color-sky-800", "color-sky-50"],
  ["color-red-950", "color-problem-50"],
];

const SCALE = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"] as const;

// Every variable in SALESGATE.md section 5.2 Dark column (68 tokens).
const DARK_PALETTE_VARS: readonly string[] = [
  "color-white",
  "color-page",
  "color-line",
  ...SCALE.map((s) => `color-slate-${s}`),
  ...SCALE.map((s) => `color-brand-${s}`),
  ...SCALE.map((s) => `color-teal-${s}`),
  "color-good-50",
  "color-good-700",
  "color-watch-50",
  "color-watch-700",
  "color-problem-50",
  "color-problem-600",
  "color-problem-700",
  "color-info-50",
  "color-info-700",
  "color-emerald-50",
  "color-emerald-100",
  "color-emerald-200",
  "color-emerald-300",
  "color-emerald-700",
  "color-emerald-800",
  "color-emerald-900",
  "color-emerald-950",
  "color-amber-50",
  "color-amber-300",
  "color-amber-700",
  "color-amber-800",
  "color-amber-950",
  "color-rose-50",
  "color-rose-700",
  "color-sky-50",
  "color-sky-100",
  "color-sky-200",
  "color-sky-800",
  "color-sky-900",
  "color-sky-950",
  "color-red-200",
  "color-red-950",
];

function expectReadable(map: Map<string, string>, fg: string, bg: string, theme: string) {
  const fgHex = map.get(fg);
  const bgHex = map.get(bg);
  expect(fgHex, `${theme}: missing --${fg}`).toBeDefined();
  expect(bgHex, `${theme}: missing --${bg}`).toBeDefined();
  const ratio = contrast(fgHex!, bgHex!);
  expect(ratio, `${theme}: --${fg} (${fgHex}) on --${bg} (${bgHex}) = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
}

describe("Salesgate design tokens in globals.css", () => {
  it("defines a .dark theme block", () => {
    expect(darkMatch).not.toBeNull();
  });

  it("meets WCAG AA (>= 4.5) for all pairs in light and dark themes", () => {
    for (const [fg, bg] of BOTH_THEME_PAIRS) {
      expectReadable(light, fg, bg, "light");
      expectReadable(dark, fg, bg, "dark");
    }
  });

  it("meets WCAG AA (>= 4.5) for dark-only raw palette pairs", () => {
    for (const [fg, bg] of DARK_ONLY_PAIRS) {
      expectReadable(dark, fg, bg, "dark");
    }
  });

  it("defines every spec 5.2 dark palette variable inside .dark", () => {
    expect(DARK_PALETTE_VARS).toHaveLength(68);
    const missing = DARK_PALETTE_VARS.filter((name) => !darkOnly.has(name));
    expect(missing).toEqual([]);
  });
});
