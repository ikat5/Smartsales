import { describe, expect, it } from "vitest";
import {
  computeWastage,
  draftFromDay,
  filterProducts,
  filterRawMaterials,
  formatProductLabel,
  prefillOutputKg,
  validateProductionForm,
  type ProductionDayResponse,
  type ProductOption,
  type RawMaterial,
} from "./production";

describe("prefillOutputKg", () => {
  it("computes cartons x case_size x weight_g / 1000 rounded to 3 decimals", () => {
    expect(prefillOutputKg(10, 60, 75)).toBe(45);
    expect(prefillOutputKg(2.5, 24, 125)).toBe(7.5);
    expect(prefillOutputKg(1, 12, 33.33)).toBe(0.4);
  });

  it("returns 0 when cartons is 0 for gram-based products", () => {
    expect(prefillOutputKg(0, 60, 75)).toBe(0);
  });

  it("returns null when weight is ml / unknown or case_size is missing, or cartons is invalid", () => {
    expect(prefillOutputKg(10, 24, null)).toBeNull();
    expect(prefillOutputKg(10, null, 75)).toBeNull();
    expect(prefillOutputKg(10, 0, 75)).toBeNull();
    expect(prefillOutputKg(10, 60, 0)).toBeNull();
    expect(prefillOutputKg(-1, 60, 75)).toBeNull();
    expect(prefillOutputKg(Number.NaN, 60, 75)).toBeNull();
  });
});

describe("computeWastage", () => {
  it("computes input, output, wastage kg and % for SRS examples", () => {
    expect(computeWastage([100], [70])).toEqual({
      inputKg: 100,
      outputKg: 70,
      wastageKg: 30,
      wastagePct: 30,
    });
    expect(computeWastage([120, 80], [100, 80, null])).toEqual({
      inputKg: 200,
      outputKg: 180,
      wastageKg: 20,
      wastagePct: 10,
    });
  });

  it("returns null wastagePct when input kg is 0", () => {
    expect(computeWastage([], [])).toEqual({
      inputKg: 0,
      outputKg: 0,
      wastageKg: 0,
      wastagePct: null,
    });
  });
});

describe("search filters for 100+ items", () => {
  const materials: RawMaterial[] = Array.from({ length: 120 }, (_, i) => ({
    id: i + 1,
    code: `RM-${String(i + 1).padStart(3, "0")}`,
    name: i === 104 ? "Refined Palm Oil" : `Material ${i + 1}`,
    unit: i % 10 === 0 ? "L" : "kg",
    source_tag: "real",
  }));

  const products: ProductOption[] = Array.from({ length: 120 }, (_, i) => ({
    id: i + 1,
    sku: `SKU-${String(i + 1).padStart(3, "0")}`,
    name: i === 112 ? "Cooling Hair Oil" : `Soap Bar ${i + 1}`,
    case_size: 24,
    weight_g: i === 112 ? null : 75,
    attrs: i === 112 ? { volume: "170 ML" } : {},
    source_tag: "real",
  }));

  it("filters 120 raw materials by name, code, or unit", () => {
    expect(filterRawMaterials(materials, "").length).toBe(120);
    expect(filterRawMaterials(materials, "palm").map((m) => m.id)).toEqual([105]);
    expect(filterRawMaterials(materials, "rm-099").map((m) => m.id)).toEqual([99]);
    expect(filterRawMaterials(materials, "nonexistent")).toEqual([]);
  });

  it("filters 120 products by name, sku, or volume", () => {
    expect(filterProducts(products, "").length).toBe(120);
    expect(filterProducts(products, "cooling").map((p) => p.id)).toEqual([113]);
    expect(filterProducts(products, "sku-050").map((p) => p.id)).toEqual([50]);
    expect(filterProducts(products, "170 ml").map((p) => p.id)).toEqual([113]);
  });

  it("formats product labels for gram and ml products", () => {
    expect(formatProductLabel(products[0])).toBe("Soap Bar 1 (SKU-001 · 75 g × 24/ctn)");
    expect(formatProductLabel(products[112])).toBe("Cooling Hair Oil (SKU-113 · 170 ML × 24/ctn)");
    expect(formatProductLabel({ id: 999, sku: "X", name: "Plain", case_size: null, weight_g: null, attrs: {}, source_tag: "real" })).toBe("Plain (X)");
  });
});

describe("validateProductionForm", () => {
  it("accepts valid form inputs and flags negative or duplicate lines", () => {
    expect(
      validateProductionForm(
        "18",
        [{ rawMaterialId: 1, kg: "100" }],
        [{ productId: 10, cartons: "12", kg: "70" }],
      ),
    ).toBeNull();
    expect(validateProductionForm("-2", [], [])).toMatch(/manpower/i);
    expect(validateProductionForm("10.5", [], [])).toMatch(/whole number/i);
    expect(validateProductionForm("10", [{ rawMaterialId: 1, kg: "-5" }], [])).toMatch(/kg/i);
    expect(
      validateProductionForm(
        "10",
        [{ rawMaterialId: 1, kg: "10" }, { rawMaterialId: 1, kg: "20" }],
        [],
      ),
    ).toMatch(/duplicate raw material/i);
    expect(validateProductionForm("10", [], [{ productId: 1, cartons: "-1", kg: "" }])).toMatch(/cartons/i);
    expect(validateProductionForm("10", [], [{ productId: 1, cartons: "2", kg: "-3" }])).toMatch(/output kg/i);
    expect(
      validateProductionForm(
        "10",
        [],
        [{ productId: 1, cartons: "2", kg: "10" }, { productId: 1, cartons: "3", kg: "15" }],
      ),
    ).toMatch(/duplicate product/i);
  });
});

describe("validateProductionForm: typed values without a choice", () => {
  it("asks for a raw material or product instead of dropping the typed kilograms", () => {
    expect(validateProductionForm("", [{ rawMaterialId: "", kg: "40" }], [])).toMatch(/choose a raw material/i);
    expect(validateProductionForm("", [], [{ productId: "", cartons: "3", kg: "" }])).toMatch(/choose a product/i);
    expect(validateProductionForm("", [], [{ productId: "", cartons: "", kg: "12" }])).toMatch(/choose a product/i);
  });

  it("still ignores a line that is completely blank", () => {
    expect(validateProductionForm("", [{ rawMaterialId: "", kg: "" }], [{ productId: "", cartons: "", kg: "" }])).toBeNull();
  });
});

describe("draftFromDay", () => {
  const empty = { manpower: "", note: "", inputs: [{ rawMaterialId: "", kg: "" }], outputs: [{ productId: "", cartons: "", kg: "" }] };

  it("gives one blank line each for a day nobody saved yet", () => {
    expect(draftFromDay(null)).toEqual(empty);
    expect(draftFromDay({ manpower: null, note: null, inputs: [], outputs: [] } as unknown as ProductionDayResponse)).toEqual(empty);
  });

  it("turns a saved day back into the strings the form edits", () => {
    const day = {
      manpower: 18,
      note: "Early shift",
      inputs: [{ raw_material_id: 5, kg: 100 }],
      outputs: [{ product_id: 2, cartons: 10, kg: 50 }, { product_id: 3, cartons: 8, kg: null }],
    } as unknown as ProductionDayResponse;
    expect(draftFromDay(day)).toEqual({
      manpower: "18",
      note: "Early shift",
      inputs: [{ rawMaterialId: 5, kg: "100" }],
      outputs: [{ productId: 2, cartons: "10", kg: "50" }, { productId: 3, cartons: "8", kg: "" }],
    });
  });

  it("keeps a manpower of zero", () => {
    expect(draftFromDay({ manpower: 0, note: null, inputs: [], outputs: [] } as unknown as ProductionDayResponse).manpower).toBe("0");
  });
});
