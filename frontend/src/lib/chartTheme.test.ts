import { describe, expect, it } from "vitest";
import { chartTheme } from "./chartTheme";
import { contrast } from "./contrast";

const SURFACE = { light: "#FFFFFF", dark: "#111E40" } as const;

describe("chartTheme", () => {
  for (const t of ["light", "dark"] as const) {
    it(`${t}: series colours reach 3:1 and axis text 4.5:1 on the surface`, () => {
      const ct = chartTheme(t);
      for (const k of ["main", "second", "highlight", "problem"] as const) expect(contrast(ct[k], SURFACE[t])).toBeGreaterThanOrEqual(3);
      expect(contrast(ct.axis, SURFACE[t])).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("themes differ", () => expect(chartTheme("light").main).not.toBe(chartTheme("dark").main));
});
