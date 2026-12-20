import { describe, expect, it } from "vitest";
import { figureFormat, figureText } from "./figure";

describe("figureFormat", () => {
  it("returns prefix/suffix and fraction digits for each unit", () => {
    expect(figureFormat("bdt")).toEqual({
      prefix: "৳",
      format: { maximumFractionDigits: 0, minimumFractionDigits: 0 },
    });
    expect(figureFormat("kg").suffix).toBe(" kg");
    expect(figureFormat("kg").format).toEqual({ maximumFractionDigits: 0, minimumFractionDigits: 0 });
    expect(figureFormat("count")).toEqual({
      format: { maximumFractionDigits: 0, minimumFractionDigits: 0 },
    });
    expect(figureFormat("pct")).toEqual({
      suffix: "%",
      format: { maximumFractionDigits: 1, minimumFractionDigits: 1 },
    });
  });
});

describe("figureText", () => {
  it("formats BDT in en-IN and bn-BD", () => {
    expect(figureText(1624, "bdt", "en")).toBe("৳1,624");
    expect(figureText(1624, "bdt", "bn")).toContain("১,৬২৪");
    expect(figureText(1624, "bdt", "bn")).toContain("৳");
  });

  it("returns en-dash for null or NaN", () => {
    expect(figureText(null, "kg", "en")).toBe("–");
    expect(figureText(null, "bdt", "bn")).toBe("–");
    expect(figureText(Number.NaN, "count", "en")).toBe("–");
  });

  it("formats pct with one decimal", () => {
    expect(figureText(20.94, "pct", "en")).toBe("20.9%");
    expect(figureText(0, "pct", "en")).toBe("0.0%");
  });

  it("uses en-IN lakh/crore grouping for counts and kg", () => {
    expect(figureText(1234567, "count", "en")).toBe("12,34,567");
    expect(figureText(500, "kg", "en")).toBe("500 kg");
    expect(figureText(-42, "count", "en")).toBe("-42");
  });
});
