import { expect, it } from "vitest";
import { areaOf, formOf, searchDealers, type Dealer } from "./dealers";

const dealer = (d: Partial<Dealer>): Dealer => ({ id: 1, code: "D1", name: "Rahman", area: null, phone: null, address: null, markets: [], logins: [], source_tag: "real", ...d });
const ALL = [
  dealer({ id: 1, code: "0227", name: "Rahman Traders", phone: "+8801712345678", markets: [{ id: 1, name: "Colony Bazar" }] }),
  dealer({ id: 2, code: "D2", name: "রহিম ট্রেডার্স", area: "Amberkhana", phone: "0821-716655" }),
];
const ids = (q: string) => searchDealers(ALL, q).map((d) => d.id);

it("finds a dealer by code, name, area, market or mobile, in any letter case", () => {
  expect(ids("  ")).toEqual([1, 2]);
  expect(ids("0227")).toEqual([1]);
  expect(ids("RAHMAN")).toEqual([1]);
  expect(ids("রহিম")).toEqual([2]);
  expect(ids("amber")).toEqual([2]);
  expect(ids("colony")).toEqual([1]);
  for (const q of ["01712-345678", "+880 1712 345678", "8801712345678", "12345"]) expect(ids(q)).toEqual([1]);
  expect(ids("0821")).toEqual([2]);
  expect(ids("nobody")).toEqual([]);
  expect(ids("+")).toEqual([]);
  expect(searchDealers([], "a")).toEqual([]);
});

it("shows the markets as the area, then the typed area, then a dash", () => {
  expect(areaOf(dealer({ area: "North", markets: [{ id: 1, name: "A" }, { id: 2, name: "B" }] }))).toBe("A, B");
  expect(areaOf(ALL[1])).toBe("Amberkhana");
  expect(areaOf(dealer({}))).toBe("–");
});

it("turns missing values into empty form fields", () => {
  expect(formOf(dealer({}))).toEqual({ code: "D1", name: "Rahman", area: "", phone: "", address: "" });
});
