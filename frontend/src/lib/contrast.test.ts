import { describe, expect, it } from "vitest";
import { composite, contrast, luminance, minContrast, parseRgb } from "./contrast";

describe("luminance", () => {
  it("computes endpoints for black and white", () => {
    expect(luminance("#000000")).toBe(0);
    expect(luminance("#FFFFFF")).toBe(1);
  });

  it("treats #RGB identically to #RRGGBB regardless of case", () => {
    expect(luminance("#000")).toBe(luminance("#000000"));
    expect(luminance("#fff")).toBe(luminance("#FFFFFF"));
    expect(luminance("#a3F")).toBe(luminance("#AA33FF"));
    expect(contrast("#0f8", "#123")).toBe(contrast("#00ff88", "#112233"));
  });

  it("handles both sides of the sRGB linearisation threshold", () => {
    // 0x0a / 255 ≈ 0.0392 <= 0.04045; 0x0b / 255 ≈ 0.0431 > 0.04045
    expect(luminance("#0a0a0a")).toBeLessThan(luminance("#0b0b0b"));
  });

  it("throws on invalid hex inputs", () => {
    for (const bad of ["red", "#12345", "", "000000", "#1234", "#1234567", "#GGGGGG", " #ffffff"]) {
      expect(() => luminance(bad), bad).toThrow();
    }
  });
});

describe("contrast", () => {
  it("returns 21 for black on white and 1 for identical colours", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#FFFFFF", "#FFFFFF")).toBe(1);
    expect(contrast("#0C193B", "#0C193B")).toBe(1);
  });

  it("is symmetric", () => {
    expect(contrast("#0C193B", "#F6F8FB")).toBe(contrast("#F6F8FB", "#0C193B"));
    expect(contrast("#D81B60", "#FFFFFF")).toBe(contrast("#FFFFFF", "#D81B60"));
  });

  it("matches known WCAG reference ratios", () => {
    expect(contrast("#0C193B", "#F6F8FB")).toBeCloseTo(16.21, 2);
    expect(contrast("#FFFFFF", "#FF3C88")).toBeCloseTo(3.36, 2);
  });
});

describe("parseRgb", () => {
  it("parses comma syntax with and without alpha", () => {
    expect(parseRgb("rgb(12, 25, 59)")).toEqual({ r: 12, g: 25, b: 59, a: 1 });
    expect(parseRgb("rgba(255, 60, 136, 0.5)")).toEqual({ r: 255, g: 60, b: 136, a: 0.5 });
    expect(parseRgb("rgba(0, 0, 0, 0)")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it("parses space syntax with and without alpha", () => {
    expect(parseRgb("rgb(12 25 59)")).toEqual({ r: 12, g: 25, b: 59, a: 1 });
    expect(parseRgb("rgb(255 60 136 / 0.5)")).toEqual({ r: 255, g: 60, b: 136, a: 0.5 });
    expect(parseRgb("rgb(255 60 136 / 50%)")).toEqual({ r: 255, g: 60, b: 136, a: 0.5 });
  });

  it("parses transparent to a = 0", () => {
    expect(parseRgb("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it("returns null for invalid inputs", () => {
    for (const bad of ["", "red", "#ffffff", "hsl(0, 0%, 0%)", "rgb(1, 2)", "rgb(a, b, c)", "rgb(1, 2, 3 / 0.5)"]) {
      expect(parseRgb(bad), bad).toBeNull();
    }
  });
});

describe("composite", () => {
  it("blends 50% white over black to #808080 (±1 per channel)", () => {
    const out = composite({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0 });
    expect(out).toMatch(/^#[0-9a-f]{6}$/);
    for (const i of [1, 3, 5]) {
      expect(Math.abs(parseInt(out.slice(i, i + 2), 16) - 0x80)).toBeLessThanOrEqual(1);
    }
  });

  it("returns top colour when alpha is 1 and under colour when alpha is 0", () => {
    expect(composite({ r: 12, g: 25, b: 59, a: 1 }, { r: 255, g: 255, b: 255 })).toBe("#0c193b");
    expect(composite({ r: 12, g: 25, b: 59, a: 0 }, { r: 246, g: 248, b: 251 })).toBe("#f6f8fb");
  });
});

describe("minContrast", () => {
  it("returns 3 for large text and 4.5 otherwise", () => {
    expect(minContrast(24, 400)).toBe(3);
    expect(minContrast(18.66, 700)).toBe(3);
    expect(minContrast(18, 700)).toBe(4.5);
    expect(minContrast(16, 400)).toBe(4.5);
    expect(minContrast(18.66, 600)).toBe(4.5);
  });
});
