import { describe, expect, it } from "vitest";
import { barDay, barHeight, daysBefore, findShops, goodsText, sumOf, weekOf, type FoundShop, type WorkDay } from "./pastDays";

const day = (n: number, sold = 0): WorkDay => ({ day: `2026-12-${String(n).padStart(2, "0")}`, planned: 0, visited: n, orders: 0, sold, collected: 0 });

describe("past days", () => {
  it("names a day under its bar in both languages", () => {
    expect(barDay("2026-12-28", "en")).toEqual({ week: "Mon", date: "28", month: "Dec" });
    expect(barDay("2026-12-28", "bn").date).toBe("২৮");
  });
  it("counts days back over a month", () => expect(daysBefore("2027-01-02", 3)).toBe("2026-12-30"));
  it("shows seven days at a time, the newest first", () => {
    const all = Array.from({ length: 16 }, (_, i) => day(i + 1));
    expect(weekOf(all, 0).map((d) => d.visited)).toEqual([10, 11, 12, 13, 14, 15, 16]);
    expect(weekOf(all, 2).map((d) => d.visited)).toEqual([1, 2]);
    expect(weekOf([], 0)).toEqual([]);
  });
  it("adds up a number", () => expect([sumOf([day(1, 10), day(2, 5)], "sold"), sumOf([], "sold")]).toEqual([15, 0]));
  it("keeps a small value visible and nothing at zero", () => expect([barHeight(0, 10), barHeight(1, 1000), barHeight(10, 10), barHeight(5, 0)]).toEqual([0, 4, 100, 0]));
  it("lists the goods of an order", () => {
    const l = ["A", "B", "C", "D", "E"].map((name, i) => ({ name, qty: i + 1 }));
    expect([goodsText(l), goodsText(l.slice(0, 1)), goodsText([]), goodsText(undefined)]).toEqual(["A × 1, B × 2, C × 3 +2", "A × 1", "", ""]);
  });
});

describe("find a shop", () => {
  const shop = (id: number, name: string, owner_name: string | null, phone: string | null): FoundShop => ({ id, name, owner_name, phone, closed: false, market: "Colony", owed: null, credit_limit: null });
  const shops = [shop(1, "Rahim Store", "Rahim", "01711000001"), shop(2, "মা স্টোর", null, null)];
  const ids = (q: string) => findShops(shops, q).map((s) => s.id);
  it("by name, owner, market or phone, with Bangla digits too", () => expect([ids("rahim"), ids("মা"), ids("colony"), ids("০১৭১১"), ids("store colony")]).toEqual([[1], [2], [1, 2], [1], [1]]));
  it("shows all without a word and none for a wrong one", () => expect([ids("  "), ids("karim")]).toEqual([[1, 2], []]));
});
