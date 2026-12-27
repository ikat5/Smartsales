import { describe, expect, it } from "vitest";
import { flip, give, paymentProblem, reasonText, restOf, setMarket, takeOff, toDraft, toPlanPayload, weekday, type DayPlan, type PlanShop } from "./dayPlan";

const shop = (id: number, market_id = 1): PlanShop => ({ id, name: `S${id}`, phone: null, market_id, market: `M${market_id}`, owed: 0, promised_day: null, reasons: [], visited: false });
const PLAN: DayPlan = {
  day: "2027-03-04", status: "suggested", auto_at: "2027-03-03T15:00:00Z", markets: [],
  salesmen: [{ id: 1, name: "A", checked_in: false, market_id: 1, shops: [shop(1), shop(2)] }, { id: 2, name: "B", checked_in: false, market_id: null, shops: [] }],
  rest: [shop(3, 2), shop(4)],
};

describe("the draft", () => {
  it("starts from the server's lists; a salesman without a market is off", () => {
    expect(toDraft(PLAN)).toEqual({ 1: { market_id: 1, shops: [1, 2] } });
    expect(restOf(PLAN, toDraft(PLAN)).map((s) => s.id)).toEqual([3, 4]);
  });
  it("moves a shop from one salesman to another", () => {
    const off = takeOff(toDraft(PLAN), 1, 2);
    expect(restOf(PLAN, off).map((s) => s.id)).toEqual([2, 3, 4]);
    expect(give(off, 2, shop(2))).toEqual({ 1: { market_id: 1, shops: [1] }, 2: { market_id: 1, shops: [2] } });
    expect(give(off, 1, shop(3, 2))[1]).toEqual({ market_id: 1, shops: [1, 3] });
  });
  it("fills another market with its free shops, and 0 is a day off", () => {
    expect(setMarket(PLAN, toDraft(PLAN), 2, 1)[2]).toEqual({ market_id: 1, shops: [4] });
    expect(setMarket(PLAN, toDraft(PLAN), 1, 0)).toEqual({});
  });
  it("sends no empty list", () => {
    expect(toPlanPayload("2027-03-04", { 1: { market_id: 1, shops: [2] }, 2: { market_id: 1, shops: [] } }))
      .toEqual({ day: "2027-03-04", salesmen: [{ salesman_id: 1, market_id: 1, shop_ids: [2] }] });
  });
});

describe("words", () => {
  it("names reasons in both languages and skips unknown ones", () => {
    expect(reasonText({ code: "promise_late", days: 3 }, "en")).toBe("Payment is 3 days late");
    expect(reasonText({ code: "promise_late", days: 3 }, "bn")).toContain("৩");
    expect(reasonText({ code: "new_one" }, "en")).toBeNull();
  });
  it("counts weekdays from Monday, like the server", () => {
    expect([weekday(0, "en"), weekday(4, "en")]).toEqual(["Mon", "Fri"]);
    expect(flip(flip([5], 4), 5)).toEqual([4]);
  });
});

it("checks a payment", () => {
  expect(paymentProblem({ paid: 0, older: 0, day: "" }, 100)).toBe("payNothing");
  expect(paymentProblem({ paid: 101, older: 0, day: "" }, 100)).toBe("payTooMuch");
  expect(paymentProblem({ paid: 101, older: 1, day: "" }, 100)).toBeNull();
  expect(paymentProblem({ paid: 0, older: 0, day: "2027-03-04" }, 100)).toBeNull();
});
