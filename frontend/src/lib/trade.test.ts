import { expect, it } from "vitest";
import { PRIMARY_SECONDARY_GROUPS, RETURNS_GROUPS, TRADE_REPORTS, tradeReport } from "./trade";

it("finds a report by its address, and nothing for an unknown one", () => {
  expect(new Set(TRADE_REPORTS.map((r) => r.name)).size).toBe(TRADE_REPORTS.length);
  for (const r of TRADE_REPORTS) expect(tradeReport(r.name)).toBe(r);
  expect(tradeReport("nothing")).toBeUndefined();
});

it("registers primary-vs-secondary and returns with all required groupings", () => {
  const pvs = tradeReport("primary-vs-secondary");
  expect(pvs?.group).toBe("day");
  expect(pvs?.groups?.map((g) => g.value)).toEqual(["day", "week", "product", "dealer", "overall"]);
  expect(PRIMARY_SECONDARY_GROUPS.map((g) => g.value)).toContain(pvs?.group);

  const ret = tradeReport("returns");
  expect(ret?.group).toBe("reason");
  expect(ret?.groups?.map((g) => g.value)).toEqual(["reason", "shop", "product", "person", "area", "region", "overall"]);
  expect(RETURNS_GROUPS.map((g) => g.value)).toContain(ret?.group);
});
