import { expect, it } from "vitest";
import { TRADE_REPORTS, tradeReport } from "./trade";

it("finds a report by its address, and nothing for an unknown one", () => {
  expect(new Set(TRADE_REPORTS.map((r) => r.name)).size).toBe(TRADE_REPORTS.length);
  for (const r of TRADE_REPORTS) expect(tradeReport(r.name)).toBe(r);
  expect(tradeReport("nothing")).toBeUndefined();
});
