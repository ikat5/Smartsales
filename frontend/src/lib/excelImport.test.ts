import { describe, expect, it } from "vitest";
import { initialMapping, isSpreadsheetName, missingRequiredFields, targetFieldsFor } from "./excelImport";

const TPL = { required: ["sku", "name"], optional: ["mrp", "ptr", "case_size", "weight_g"] };

describe("isSpreadsheetName", () => {
  it("recognises .xls and .xlsx case-insensitively", () => {
    expect(isSpreadsheetName("Price List.xls")).toBe(true);
    expect(isSpreadsheetName("STOCK.XLSX")).toBe(true);
    expect(isSpreadsheetName("products.csv")).toBe(false);
  });
});

describe("targetFieldsFor", () => {
  it("marks sku optional for products and keeps other required fields required", () => {
    const fields = targetFieldsFor("products", TPL);
    expect(fields.find((f) => f.key === "sku")?.required).toBe(false);
    expect(fields.find((f) => f.key === "name")?.required).toBe(true);
  });
  it("keeps all required fields required for other kinds", () => {
    const fields = targetFieldsFor("shops", { required: ["shop_id", "name"], optional: [] });
    expect(fields.every((f) => f.required)).toBe(true);
  });
});

describe("initialMapping & missingRequiredFields", () => {
  it("prefers saved mapping columns present in headers over suggested mapping", () => {
    const headers = ["NAME OF PRODUCTS", "M.R.P (PER PCS)", "PACK (PCS)"];
    const saved = { name: "NAME OF PRODUCTS", mrp: "M.R.P (PER PCS)", ptr: "OLD_COL" };
    const suggested = { name: "NAME OF PRODUCTS", case_size: "PACK (PCS)" };
    const m = initialMapping(headers, saved, suggested);
    expect(m).toEqual({ name: "NAME OF PRODUCTS", mrp: "M.R.P (PER PCS)" });
  });

  it("replaces a saved column that was renamed in the file, but maps nothing the user left out", () => {
    const m = initialMapping(["Name", "T.P", "Pack"], { name: "Name", ptr: "TRADE PRICE" }, { name: "Name", ptr: "T.P", case_size: "Pack" });
    expect(m).toEqual({ name: "Name", ptr: "T.P" });
  });

  it("falls back to suggested mapping when saved mapping is null or none of its columns match", () => {
    const headers = ["NAME OF PRODUCTS", "PACK (PCS)"];
    expect(initialMapping(headers, null, { name: "NAME OF PRODUCTS" })).toEqual({ name: "NAME OF PRODUCTS" });
    expect(initialMapping(headers, { name: "GONE" }, { name: "NAME OF PRODUCTS" })).toEqual({ name: "NAME OF PRODUCTS" });
  });

  it("reports missing required fields accurately", () => {
    expect(missingRequiredFields("products", TPL, { mrp: "M.R.P" })).toEqual(["name"]);
    expect(missingRequiredFields("products", TPL, { name: "NAME OF PRODUCTS" })).toEqual([]);
  });
});
