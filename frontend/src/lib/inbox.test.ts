import { describe, expect, it } from "vitest";
import { dhakaToday, inboxPath, isDay, ordersOf, readableDay, toPrint, type Inbox, type InboxOrder } from "./inbox";

const order = (id: number): InboxOrder => ({ id, order_no: `n${id}`, status: "placed", delivery_day: "2027-03-02", shop: "S", owner_name: null, phone: null, market: "M", route: "R", lines: [], total: 0 });
const INBOX: Inbox = {
  day: "2027-03-02", count: 3, total: 0,
  markets: [
    { id: 1, name: "Amber", routes: [{ id: 9, name: "R9", orders: [order(2)] }] },
    { id: 2, name: "Colony", routes: [{ id: 10, name: "R1", orders: [order(1), order(4)] }, { id: null, name: null, orders: [order(3)] }] },
  ],
};

describe("isDay", () => {
  it("accepts a real day and rejects the rest", () => {
    expect(isDay("2027-03-02")).toBe(true);
    expect(isDay("2028-02-29")).toBe(true);
    for (const bad of ["", "2027-3-2", "2027-02-30", "2027-13-01", "tomorrow", "2027-03-02T10:00"]) expect(isDay(bad), bad).toBe(false);
  });
});

describe("inboxPath", () => {
  it("asks for the default day when no valid day is chosen", () => {
    expect(inboxPath(null)).toBe("/trade/inbox");
    expect(inboxPath("2027-02-30")).toBe("/trade/inbox");
    expect(inboxPath("")).toBe("/trade/inbox");
  });
  it("asks for the chosen day", () => expect(inboxPath("2027-03-05")).toBe("/trade/inbox?day=2027-03-05"));
});

describe("print list", () => {
  it("follows the screen: market, route, order", () => expect(ordersOf(INBOX).map((o) => o.id)).toEqual([2, 1, 4, 3]));
  it("prints all, or one", () => {
    expect(toPrint(INBOX, null)).toHaveLength(4);
    expect(toPrint(INBOX, 4).map((o) => o.id)).toEqual([4]);
    expect(toPrint(INBOX, 99)).toEqual([]);
  });
  it("is empty for a day without orders", () => expect(ordersOf({ day: "x", count: 0, total: 0, markets: [] })).toEqual([]));
});

describe("readableDay", () => {
  it("says today, tomorrow and yesterday with the date, in Bangla and English", () => {
    expect(readableDay("2026-12-20", "2026-12-20", "en")).toBe("Today, Sun 20 Dec");
    expect(readableDay("2026-12-21", "2026-12-20", "en")).toBe("Tomorrow, Mon 21 Dec");
    expect(readableDay("2026-12-19", "2026-12-20", "en")).toBe("Yesterday, Sat 19 Dec");
    expect(readableDay("2026-12-21", "2026-12-20", "bn")).toBe("আগামীকাল, সোম ২১ ডিসেম্বর");
    expect(readableDay("2026-12-20", "2026-12-20", "bn")).toBe("আজ, রবি ২০ ডিসেম্বর");
  });
  it("gives only the date for a day further out, across a month end", () => {
    expect(readableDay("2026-12-25", "2026-12-20", "en")).toBe("Fri 25 Dec");
    expect(readableDay("2027-01-01", "2026-12-31", "en")).toBe("Tomorrow, Fri 1 Jan");
    expect(readableDay("2026-12-25", "2026-12-20", "bn")).toBe("শুক্র ২৫ ডিসেম্বর");
  });
  it("is empty for a half-typed or invalid day", () => {
    expect(readableDay("2026-1", "2026-12-20", "en")).toBe("");
    expect(readableDay("2026-12-20", "bad", "en")).toBe("");
  });
});

it("works out today in Bangladesh, not in the browser's zone", () => expect(dhakaToday(new Date("2026-12-20T19:00:00Z"))).toBe("2026-12-21"));
