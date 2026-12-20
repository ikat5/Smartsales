import { describe, expect, it } from "vitest";
import { contrast, luminance } from "./contrast";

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
