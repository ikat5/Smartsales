import { describe, expect, it } from "vitest";
import { areaChoices, change, dataCell, pageText, shownColumns, sky, tablePath, valueOf, withFilters, type Area, type DataColumn } from "./dataTables";

const col = (key: string, kind: DataColumn["kind"] = "text"): DataColumn => ({ key, kind, label: key, sortable: true });

describe("tablePath", () => {
  it("leaves out what is empty", () => {
    expect(tablePath("lines", { product_id: "3", dealer_id: undefined, district: "" }, { q: "  " })).toBe("/data/table/lines?product_id=3&limit=50");
  });
  it("sorts, searches and turns the page", () => {
    expect(tablePath("shops", {}, { q: "রহিম", sort: "ordered", desc: false, offset: 100 })).toBe(`/data/table/shops?q=${encodeURIComponent("রহিম")}&sort=ordered&desc=false&limit=50&offset=100`);
  });
  it("asks for all rows in a file", () => {
    expect(tablePath("products", { tier: "A" }, { format: "xlsx", offset: 50 })).toBe("/data/table/products?tier=A&format=xlsx");
  });
  it("adds filters to another address", () => {
    expect(withFilters("/data/overview", {})).toBe("/data/overview");
    expect(withFilters("/data/overview", { date_from: "2026-12-01" })).toBe("/data/overview?date_from=2026-12-01");
  });
});

describe("areas", () => {
  const areas: Area[] = [
    { district_id: "d1", district: "Sylhet", upazila_id: "u1", upazila: "Beanibazar", union_id: "n1", union: "Alinagar", locality: "Bazar" },
    { district_id: "d1", district: "Sylhet", upazila_id: "u1", upazila: "Beanibazar", union_id: "n2", union: "Charkhai", locality: null },
    { district_id: "d2", district: "Habiganj", upazila_id: "u2", upazila: "Bahubal", union_id: "n3", union: "Putijuri", locality: "Hat" },
  ];
  it("offers each area once, inside the wider one", () => {
    expect(areaChoices(areas, {}, "district").map((c) => c.label)).toEqual(["Habiganj", "Sylhet"]);
    expect(areaChoices(areas, { district: "d1" }, "upazila")).toEqual([{ value: "u1", label: "Beanibazar" }]);
    expect(areaChoices(areas, { district: "d1", upazila: "u1" }, "union").map((c) => c.value)).toEqual(["n1", "n2"]);
    expect(areaChoices(areas, { union: "n2" }, "locality")).toEqual([]);
    expect(areaChoices([], {}, "district")).toEqual([]);
  });
  it("empties the smaller areas when a wider one changes", () => {
    expect(change({ district: "d1", upazila: "u1", union: "n1", tier: "A" }, "district", "d2")).toEqual({ district: "d2", tier: "A" });
    expect(change({ upazila: "u1", union: "n1" }, "upazila", "")).toEqual({ upazila: undefined });
  });
});

describe("cells", () => {
  it("shows an unknown value as unknown and zero as zero", () => {
    expect(dataCell(col("dealer_stock", "number"), null)).toBe("–");
    expect(dataCell(col("dealer_stock", "number"), 0)).toBe("0");
  });
  it("writes codes as words and leaves names alone", () => {
    expect(dataCell(col("status"), "part_delivered")).toBe("Partly delivered");
    expect(dataCell(col("name"), "part_delivered")).toBe("part_delivered");
    expect(dataCell(col("ramadan"), false)).toBe("No");
    expect(dataCell(col("weather_code", "number"), 63)).toBe("Rain");
    expect([sky(0), sky(2), sky(45), sky(81), sky(95), sky(null)]).toEqual(["Clear", "Clouds", "Fog", "Showers", "Thunderstorm", "–"]);
  });
  it("puts the taka beside the quantity and not in a second column", () => {
    const cols = [col("name"), col("ordered", "number"), col("ordered_value", "money"), col("avg_price", "money")];
    expect(shownColumns(cols, ["name", "ordered", "gone"], false).map((c) => c.key)).toEqual(["name", "ordered"]);
    expect(shownColumns(cols, ["name"], true).map((c) => c.key)).toEqual(["name", "ordered", "avg_price"]);
    expect(valueOf("ordered", { source_tag: "real", ordered_value: 1300 })).toBe("৳1,300");
    expect(valueOf("orders", { source_tag: "real" })).toBeNull();
  });
  it("says which rows are shown", () => {
    expect(pageText({ total: 120, offset: 50, rows: Array(50) })).toBe("51–100 of 120");
    expect(pageText({ total: 0, offset: 0, rows: [] })).toBe("No rows");
  });
});
