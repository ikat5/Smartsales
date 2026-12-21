import { describe, expect, it } from "vitest";
import type { Alert } from "./alerts";
import { MAX_ATTENTION, attention, dhakaToday, kpis, type Inputs } from "./dashboard";

const TODAY = "2026-12-20";
const alert = (id: number, kind: string, seen_at: string | null = null) => ({ id, kind, seen_at } as Alert);
const report = (rows: Record<string, unknown>[]) => ({ date_from: TODAY, date_to: TODAY, group: "overall", columns: [], rows: rows.map((r) => ({ source_tag: "simulated", ...r })) });
const production = (o: object = {}) => ({ day: TODAY, exists: true, output_kg: 760.8, wastage_pct: 9, high_wastage: false, threshold_pct: 15, source_tag: "simulated", recent_days: [], ...o });
// Everything loaded and fine.
const calm = (): Inputs => ({
  alerts: { unread: 0, items: [] },
  production: production(),
  trade: report([{ day: TODAY, lifted: 4, cartons: 30, sales: 100000, cash_in: 60000, cash_out: 0 }]),
  attendance: report([{ assigned: 6, present: 5, on_time: 5, late: 0 }]),
  shop: null, // no uploaded shop sales
});

describe("dhakaToday", () => {
  it("is the Bangladesh date, not the browser's", () => {
    expect(dhakaToday(new Date("2026-12-19T19:00:00Z"))).toBe("2026-12-20"); // 01:00 in Dhaka
    expect(dhakaToday(new Date("2026-12-20T17:59:00Z"))).toBe("2026-12-20");
  });
});

describe("attention", () => {
  it("says so when nothing needs attention", () => {
    const a = attention(calm(), TODAY);
    expect(a.items).toEqual([]);
    expect(a.headline).toBe("Nothing needs attention today");
    expect(a.notLoaded).toEqual([]);
  });
  it("puts problems before watch items and keeps the order within each", () => {
    const a = attention({ ...calm(), production: production({ exists: false }), alerts: { unread: 2, items: [alert(2, "late_arrival"), alert(1, "geofence_exit")] }, attendance: report([{ assigned: 6, present: 0, on_time: 0, late: 0 }]) }, TODAY);
    expect(a.items.map((i) => [i.status, i.id])).toEqual([["problem", "alerts"], ["watch", "production"], ["watch", "attendance"]]);
    expect(a.items[0].text).toBe("2 unread alerts");
    expect(a.headline).toBe("3 things need your attention today");
  });
  it("counts only unread problem alerts: an on-time arrival is good news", () => {
    const a = attention({ ...calm(), alerts: { unread: 3, items: [alert(3, "on_time_arrival"), alert(2, "late_arrival", "2026-12-20T03:00:00Z"), alert(1, "late_arrival")] } }, TODAY);
    expect(a.items.map((i) => i.text)).toEqual(["1 unread alert"]);
  });
  it("takes the wastage limit from the API, never from the UI", () => {
    const a = attention({ ...calm(), production: production({ high_wastage: true, wastage_pct: 20.85, threshold_pct: 15 }) }, TODAY);
    expect(a.items[0]).toMatchObject({ status: "problem", id: "production", text: "Wastage was 20.9%, above the 15% limit" });
    expect(attention({ ...calm(), production: production({ high_wastage: true, wastage_pct: 12, threshold_pct: null }) }, TODAY).items[0].text).toBe("Wastage was 12%, above the limit");
  });
  it("watches a day with no dealer lifting and no salesman in", () => {
    const a = attention({ ...calm(), trade: report([{ day: TODAY, lifted: 0, cartons: 50, sales: 1, cash_in: 0, cash_out: 0 }]) }, TODAY);
    expect(a.items.map((i) => i.id)).toEqual(["trade"]);
    expect(attention({ ...calm(), trade: report([]) }, TODAY).items.map((i) => i.id)).toEqual(["trade"]); // no row for today at all
  });
  it("caps the list and says how many more there are", () => {
    const all = attention({ alerts: { unread: 9, items: Array.from({ length: 9 }, (_, i) => alert(i + 1, "late_arrival")) }, production: production({ exists: false }), trade: report([]), attendance: report([{ assigned: 6, present: 0, late: 0 }]) }, TODAY);
    expect(MAX_ATTENTION).toBe(3);
    expect(all.items.map((i) => i.id)).toEqual(["alerts", "production", "trade"]);
    expect(all.more).toBe(1);
    expect(all.headline).toBe("4 things need your attention today");
  });
  it('reports an endpoint that did not load as "not loaded", never as all clear', () => {
    const a = attention({ ...calm(), trade: undefined, alerts: undefined }, TODAY);
    expect(a.notLoaded).toEqual(["alerts", "trade"]);
    expect(a.headline).toBe("Nothing flagged, but alerts and trade did not load");
    expect(a.headline).not.toMatch(/Nothing needs attention/);
    expect(attention({}, TODAY).notLoaded).toEqual(["alerts", "production", "trade", "field", "shop sales"]);
  });
  it("still lists what it found when another part did not load", () => {
    const a = attention({ ...calm(), attendance: undefined, production: production({ high_wastage: true, wastage_pct: 20, threshold_pct: 15 }) }, TODAY);
    expect(a.items.map((i) => i.id)).toEqual(["production"]);
    expect(a.notLoaded).toEqual(["field"]);
    expect(a.headline).toBe("1 thing needs your attention today");
  });
});

describe("kpis", () => {
  const by = (k: ReturnType<typeof kpis>, id: string) => k.find((x) => x.id === id)!;
  it("reads today's row and compares it with the day before", () => {
    const k = kpis({ ...calm(), trade: report([{ day: "2026-12-18", sales: 50000, cash_in: 10000 }, { day: "2026-12-19", sales: 80000, cash_in: 0 }, { day: TODAY, sales: 100000, cash_in: 60000 }]) }, TODAY);
    expect(by(k, "sales")).toMatchObject({ value: 100000, unit: "bdt", tag: "simulated" });
    expect(by(k, "sales").delta).toEqual({ text: "25% more than yesterday", dir: "up" });
    expect(by(k, "cash").delta?.text).toBe("Up from none yesterday");
  });
  it("shows no value, never zero, when there is no row or the part did not load", () => {
    const k = kpis({ ...calm(), trade: report([]), production: undefined }, TODAY);
    expect(by(k, "sales").value).toBeNull();
    expect(by(k, "output").value).toBeNull();
    expect(by(k, "output").delta).toBeNull();
  });
  it("shows output only for a day that was entered, and the people present of those expected", () => {
    const k = kpis({ ...calm(), production: production({ exists: false, output_kg: 0 }) }, TODAY);
    expect(by(k, "output").value).toBeNull();
    expect(by(kpis(calm(), TODAY), "present")).toMatchObject({ value: 5, sub: "of 6 expected" });
  });
  it("compares output with the last earlier day in the production list", () => {
    const p = production({ output_kg: 800, recent_days: [{ day: TODAY, output_kg: 800 }, { day: "2026-12-18", output_kg: 600 }, { day: "2026-12-19", output_kg: 1000 }] });
    expect(by(kpis({ ...calm(), production: p }, TODAY), "output").delta?.text).toBe("20% less than yesterday");
  });
  it("does not call an older day yesterday", () => {
    const k = kpis({ ...calm(), trade: report([{ day: "2026-12-10", sales: 5, cash_in: 5 }, { day: TODAY, sales: 100, cash_in: 60 }]) }, TODAY);
    expect(by(k, "sales").delta).toBeNull();
    expect(by(k, "cash").delta).toBeNull();
  });
});

describe("kpis with uploaded shop sales", () => {
  const sale = (latest: object | null) => kpis({ ...calm(), shop: { last_day: null, rows: [], latest: latest as never } }, TODAY)[0];
  it("names the week of a weekly total, and does not use the dealer lifting", () =>
    expect(sale({ start: "2026-12-07", end: "2026-12-13", sales: 1100, previous: 1000, source_tag: "real" })).toMatchObject({ label: "Sales, week of 7 Dec", value: 1100, delta: { text: "10% more than the week before", dir: "up" }, tag: "real" }));
  it("says today only for a daily figure of today", () => {
    expect(sale({ start: TODAY, end: TODAY, sales: 5, previous: 5, source_tag: "real" })).toMatchObject({ label: "Sales today", delta: { text: "Same as yesterday" } });
    expect(sale({ start: "2026-12-18", end: "2026-12-18", sales: 5, previous: null, source_tag: "real" })).toMatchObject({ label: "Sales on 18 Dec", delta: null });
    expect(sale({ start: "2026-12-14", end: TODAY, sales: 5, previous: null, source_tag: "real" }).label).toBe("Sales, week of 14 Dec"); // a weekly total that ends today
  });
  it("has no value when nothing is stored or it did not load", () => {
    expect(sale(null).value).toBeNull();
    expect(kpis({ ...calm(), shop: undefined }, TODAY)[0].value).toBeNull();
  });
});

describe("cash in", () => {
  const cash = (rows: Record<string, unknown>[] | undefined) => kpis({ ...calm(), trade: rows && report(rows) }, TODAY)[1];
  it("falls back to the last day with a payment and names it", () =>
    expect(cash([{ day: "2026-12-10", cash_in: 700 }, { day: "2026-12-15", cash_in: 900 }, { day: "2026-12-18", cash_in: 0 }, { day: TODAY, cash_in: 0, sales: 4 }])).toMatchObject({ label: "Cash in on 15 Dec", value: 900, delta: null }));
  it("never takes cash from sales: no payment is no value, with the way to enter one", () => {
    expect(cash([{ day: TODAY, sales: 5000, cash_in: 0 }])).toMatchObject({ label: "Cash in today", value: null, link: { href: "/company/trade/cash" } });
    expect(cash([]).sub).toMatch(/No payment/);
    expect(cash(undefined).sub).toBeUndefined();
  });
});
