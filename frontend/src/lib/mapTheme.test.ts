import { describe, expect, it } from "vitest";
import { contrast } from "./contrast";
import { RAMP, RAMP_DARK, mapChrome, rampFor, rasterPaint } from "./mapTheme";
import { PALETTE, PALETTE_DARK, colourFor, paletteFor } from "./palette";
import { MARK, MARK_DARK, markFor } from "./supply";

const DARK_CANVAS = "#0C193B";

describe("mapTheme", () => {
  it("inverts raster tiles in dark mode and softens them in light mode", () => {
    const dark = rasterPaint("dark");
    expect(dark["raster-brightness-min"]).toBe(1);
    expect(dark["raster-brightness-max"]).toBe(0);
    expect(dark["raster-saturation"]).toBe(-1);
    expect(dark["raster-opacity"]).toBe(0.55);
    expect(dark["raster-contrast"]).toBe(-0.15);

    const light = rasterPaint("light");
    expect(light["raster-brightness-min"]).toBe(0);
    expect(light["raster-brightness-max"]).toBe(1);
    expect(light["raster-saturation"]).toBe(-0.5);
    expect(light["raster-opacity"]).toBe(0.9);
    expect(light["raster-contrast"]).toBe(0);
  });

  it("mapChrome label has >= 4.5 contrast against bg in both themes", () => {
    const dark = mapChrome("dark");
    const light = mapChrome("light");
    expect(contrast(dark.label, dark.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light.label, light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(dark.bg).toBe(DARK_CANVAS);
    expect(light.bg).toBe("#F6F8FB");
  });

  it("every PALETTE_DARK colour has >= 3.0 contrast against #0C193B", () => {
    expect(PALETTE_DARK.length).toBe(PALETTE.length);
    for (const hex of PALETTE_DARK) {
      expect(contrast(hex, DARK_CANVAS), `${hex} on ${DARK_CANVAS}`).toBeGreaterThanOrEqual(3.0);
    }
  });

  it("every MARK_DARK colour has >= 3.0 contrast against #0C193B", () => {
    expect(Object.keys(MARK_DARK).sort()).toEqual(Object.keys(MARK).sort());
    for (const [k, hex] of Object.entries(MARK_DARK)) {
      expect(contrast(hex, DARK_CANVAS), `MARK_DARK.${k} (${hex}) on ${DARK_CANVAS}`).toBeGreaterThanOrEqual(3.0);
    }
  });

  it("selects light or dark palettes, markers, and ramps by theme", () => {
    expect(paletteFor("light")).toBe(PALETTE);
    expect(paletteFor("dark")).toBe(PALETTE_DARK);
    expect(colourFor(["a", "b"])).toEqual({ a: PALETTE[0], b: PALETTE[1] });
    expect(colourFor(["a", "b"], "dark")).toEqual({ a: PALETTE_DARK[0], b: PALETTE_DARK[1] });
    expect(markFor("light")).toBe(MARK);
    expect(markFor("dark")).toBe(MARK_DARK);
    expect(rampFor("light")).toBe(RAMP);
    expect(rampFor("dark")).toBe(RAMP_DARK);
  });
});
