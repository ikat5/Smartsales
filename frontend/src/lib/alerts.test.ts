import { describe, expect, it } from "vitest";
import { alertText, badge, clock, isProblem, newArrivals, newestId, type Alert } from "./alerts";

const alert = (over: Partial<Alert>): Alert => ({ id: 1, day: "2026-12-20", ts: "2026-12-20T03:00:00Z", kind: "on_time_arrival", detail: {}, seen_at: null, source_tag: "simulated", sr: "Hasan", sr_phone: null, market: "Colony Bazar", route: null, ...over });

describe("alertText", () => {
  it.each<[Partial<Alert>, string]>([
    [{}, "Hasan, on the location, on time"],
    [{ kind: "late_arrival", detail: { minutes_late: 10 } }, "Hasan arrived late by 10 min at Colony Bazar"],
    [{ kind: "late_arrival", market: null }, "Hasan arrived late at the market"],
    [{ kind: "geofence_exit" }, "Hasan left Colony Bazar"],
    [{ kind: "work_ended" }, "Hasan finished work"],
    [{ kind: "work_ended", detail: { resumed_at: "2026-12-20T07:10:00Z" } }, "Hasan finished work, started again at 13:10"],
    [{ kind: "geofence_exit", detail: { returned_at: "2026-12-20T07:10:00Z" } }, "Hasan left Colony Bazar, back at 13:10"],
    [{ kind: "visit_short", detail: { shop: "Ma Store", minutes: 9, planned_min: 20 } }, "Hasan: short visit at Ma Store, 9 min (planned 20)"],
    [{ kind: "visit_long" }, "Hasan: long visit"],
    [{ kind: "failed_push", detail: { count: 10 } }, "Hasan tried to push 10 products and could not"],
    [{ kind: "failed_push", detail: { count: 1 } }, "Hasan tried to push 1 product and could not"],
    [{ kind: "high_wastage", sr: null, detail: { pct: 30 } }, "High wastage in production: 30%"],
    [{ kind: "high_wastage", detail: { pct: 0 } }, "High wastage in production: 0%"],
    [{ kind: "late_arrival", sr: null }, "A salesman arrived late at Colony Bazar"],
    [{ kind: "new_kind" }, "new kind"],
  ])("%o", (over, text) => expect(alertText(alert(over))).toBe(text));
});

describe("newArrivals", () => {
  const items = [alert({ id: 5 }), alert({ id: 4, kind: "late_arrival" }), alert({ id: 3 }), alert({ id: 2, seen_at: "2026-12-20T04:00:00Z" })];
  it("is quiet on the first load", () => expect(newArrivals(items, null)).toEqual([]));
  it("returns only new, unread, on-time arrivals, oldest first", () => {
    expect(newArrivals(items, 1).map((a) => a.id)).toEqual([3, 5]);
    expect(newArrivals(items, 3).map((a) => a.id)).toEqual([5]);
    expect(newArrivals(items, 5)).toEqual([]);
  });
  it("works after an empty first load", () => expect(newArrivals(items, newestId([])).map((a) => a.id)).toEqual([3, 5]));
});

it("small helpers", () => {
  expect(newestId([{ id: 3 }, { id: 9 }, { id: 4 }])).toBe(9);
  expect([badge(1), badge(99), badge(100)]).toEqual(["1", "99", "99+"]);
  expect([isProblem({ kind: "on_time_arrival" }), isProblem({ kind: "work_ended" }), isProblem({ kind: "geofence_exit" })]).toEqual([false, false, true]);
  expect(clock("2026-12-20T18:30:00Z")).toBe("00:30"); // Bangladesh is 6 hours ahead
});
