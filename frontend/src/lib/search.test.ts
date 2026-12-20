import { expect, it } from "vitest";
import { searchSalesmen } from "./search";

const ALL = [
  { ext_id: "SM-001", name: "Rahim Uddin", phone: null },
  { ext_id: "SM-002", name: "করিম মিয়া", phone: "+8801712345678" },
  { ext_id: "SM-010", name: null, phone: null },
];
const ids = (q: string) => searchSalesmen(ALL, q).map((m) => m.ext_id);

it("finds a salesman by name, ID or mobile, in any letter case", () => {
  expect(ids("  ")).toEqual(["SM-001", "SM-002", "SM-010"]);
  expect(ids("rahim")).toEqual(["SM-001"]);
  expect(ids(" UDDIN ")).toEqual(["SM-001"]);
  expect(ids("করিম")).toEqual(["SM-002"]);
  expect(ids("sm-01")).toEqual(["SM-010"]);
  for (const q of ["01712-345678", "+880 1712 345678", "12345"]) expect(ids(q)).toEqual(["SM-002"]);
  expect(ids("nobody")).toEqual([]);
  expect(searchSalesmen([], "a")).toEqual([]);
});
