import { describe, expect, it } from "vitest";
import { dotState, elapsed, endPayload, endProblem, isDone, jobsText, movedCount, needsComment, nextStop, routeChanges, routeMark, stopsOf, visitStop, type Stop } from "./srDay";
import type { Plan } from "./order";

const stop = (id: number, x: Partial<Stop> = {}): Stop => ({ id, name: `Shop ${id}`, owner_name: null, seq: id, visit_id: null, status: null, ...x });
const order = (status: "requested" | "placed") => ({ id: 1, order_no: "1", status, rest_open: false, channel: "app", delivery_day: "2027-03-01", total: 10 });

describe("the salesman's day", () => {
  it("puts the stops of all routes in walking order", () => {
    const p = { market: null, routes: [{ id: 1, name: "A", shops: [stop(1, { no: 3 }), stop(2, { no: 1 })] }, { id: 2, name: "B", shops: [stop(3, { no: 2 })] }] } as Plan;
    expect(stopsOf(p).map((s) => s.id)).toEqual([2, 3, 1]);
    expect(stopsOf(undefined)).toEqual([]);
  });
  it("goes on with an open visit before a new stop", () => {
    expect(nextStop([stop(1, { status: "ordered" }), stop(2), stop(3, { status: "open" })])?.id).toBe(3);
    expect(nextStop([stop(1, { status: "no_order" })])).toBeNull();
    expect(isDone(stop(1, { status: "open" }))).toBe(false);
  });
  it("marks each stop", () => {
    const a = stop(1, { status: "ordered" }), b = stop(2), c = stop(3, { moved_from: "2027-03-01" }), d = stop(4);
    expect([a, b, c, d].map((s) => dotState(s, b))).toEqual(["done", "now", "moved", "left"]);
    expect(movedCount([a, b, c, d])).toBe(1);
  });
  it("says what to do at a shop", () => {
    expect(jobsText(stop(1), "en")).toBe("Take order");
    expect(jobsText(stop(1, { owed: 1800 }), "en")).toBe("Take order, collect ৳\u00a01,800");
    expect(jobsText(stop(1, { owed: 5, orders: [order("placed"), order("requested")] }), "en")).toBe("Deliver 1 order, collect ৳\u00a05");
    expect(jobsText(stop(1, { owed: 5, only_jobs: ["collect"] }), "en")).toBe("collect ৳\u00a05");
  });
  it("asks for a comment when nobody else can check the reason", () => {
    expect((["no_need", "owner_away", "closed", "price", "due", "no_stock", "refused", "other"] as const).filter(needsComment)).toEqual(["owner_away", "closed", "refused", "other"]);
    expect(needsComment(null)).toBe(false);
  });
  it("finishes the day only with a reason for every missed shop", () => {
    const d = { missed: [{ id: 1, name: "A", days: 1, reason: null }, { id: 2, name: "B", days: 1, reason: null }] };
    expect(endProblem(d, {})).toEqual({ key: "endNeedWhy", shop: "A" });
    expect(endProblem(d, { 1: { reason: "rain", note: "" }, 2: { reason: "other", note: " " } })).toEqual({ key: "endNeedNote", shop: "B" });
    expect(endProblem(d, { 1: { reason: "rain", note: "" }, 2: { reason: "other", note: "Bridge" } })).toBeNull();
    expect(endProblem({ missed: [] }, {})).toBeNull();
    expect(endPayload({ 2: { reason: "other", note: " Bridge " } })).toEqual({ reasons: [{ shop_id: 2, reason: "other", note: "Bridge" }] });
  });
  it("counts the time in the shop", () => {
    expect([elapsed(0, 372_000), elapsed(0, 3_725_000), elapsed(5, 0)]).toEqual(["06:12", "1:02:05", "00:00"]);
  });
  it("sees what the dealer changed", () => {
    const old = routeMark([stop(1), stop(2)]);
    expect(routeChanges(null, [stop(1)])).toBeNull();
    expect(routeChanges(old, [stop(1), stop(2)])).toBeNull();
    expect(routeChanges(old, [stop(2), stop(1)])).toEqual({ added: [], gone: [], order: true });
    expect(routeChanges(old, [stop(1), stop(3)])).toEqual({ added: ["Shop 3"], gone: ["Shop 2"], order: false });
    expect(routeChanges("", [stop(3)])).toEqual({ added: ["Shop 3"], gone: [], order: false });
  });
});

describe("a visit before Start work", () => {
  const at = { status: "on_time" };
  it("stops until the work has started, and again after it ended", () => {
    expect(visitStop({ attendance: null }, false)).toBe("start");
    expect(visitStop({ attendance: at, ended_at: null }, false)).toBeNull();
    expect(visitStop({ attendance: at, ended_at: "2026-12-28T10:00:00Z" }, false)).toBe("again");
  });
  it("is allowed without internet, and while nothing is known", () => {
    expect(visitStop({ attendance: null }, true)).toBeNull();
    expect(visitStop(undefined, false)).toBeNull();
  });
});
