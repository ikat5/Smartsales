import { describe, expect, it } from "vitest";
import { monthBefore, monthDays, pickEntries, pickShops, spanDays, type BookEntry, type ShopNumbers } from "./dealerDay";

const s = (id: number, x: Partial<ShopNumbers>) => ({ id, name: `Shop ${id}`, code: `S${id}`, owner_name: null, phone: null, market: "Bazar", salesman_id: 1, owed: 0, pending: 0, requested: 0, promised_day: null, ...x }) as ShopNumbers;

describe("shops of the dealer", () => {
  const all = [s(1, { owed: 10 }), s(2, { owed: 90, pending: 1 }), s(3, { requested: 1, salesman_id: 2, promised_day: "2027-01-01" }), s(4, { owed: -5 })];
  it("puts the one that owes most first and filters", () => {
    expect(pickShops(all, "", "all", 0).map((x) => x.id)).toEqual([2, 1, 3, 4]);
    expect(pickShops(all, "", "owes", 0).map((x) => x.id)).toEqual([2, 1]);
    expect(pickShops(all, "", "pending", 0).map((x) => x.id)).toEqual([2, 3]);
    expect(pickShops(all, "", "promised", 0).map((x) => x.id)).toEqual([3]);
    expect(pickShops(all, "bazar s3", "all", 2).map((x) => x.id)).toEqual([3]);
    expect(pickShops(all, "nothing", "all", 0)).toEqual([]);
  });
});
describe("cash book", () => {
  it("shows a hand-over as its own group, never as shop money", () => {
    const es = [{ kind: "payment" }, { kind: "hand_over" }, { kind: "company_payment" }, { kind: "sale" }] as BookEntry[];
    expect([pickEntries(es, "all").length, pickEntries(es, "shops").length, pickEntries(es, "men")[0].kind]).toEqual([4, 1, "hand_over"]);
  });
});
describe("periods", () => {
  it("starts a month at its first day and ends the running one today", () => {
    expect(spanDays("month", "2027-01-15")).toEqual(["2027-01-01", "2027-01-15"]);
    expect(spanDays("week", "2027-01-03")).toEqual(["2026-12-28", "2027-01-03"]);
    expect(spanDays("today", "2027-01-03")).toEqual(["2027-01-03", "2027-01-03"]);
    expect([monthDays("2027-02", "2027-03-05"), monthDays("2027-03", "2027-03-05")]).toEqual([["2027-02-01", "2027-02-28"], ["2027-03-01", "2027-03-05"]]);
    expect([monthBefore("2027-01"), monthBefore("2027-03", 2)]).toEqual(["2026-12", "2027-01"]);
  });
});
