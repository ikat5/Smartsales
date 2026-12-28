import { expect, it, test } from "vitest";
import { canTakeBack, openInvoices, payment, type DealerAccount, type Entry, type PayForm } from "./dealerAccount";
import { emTone, handOver, movable, reportProblem, STATUSES, TYPES } from "./emergency";
import { en, bn } from "./i18n";
import { changed, formOfHoliday, holidayPayload, suggested, type AreaMarket, type Holiday, type Suggestion } from "./territory";

const market = (id: number, dealer_id: number | null) => ({ id, name: `M${id}`, dealer_id, shops: 1, upazila: null, district: null, lon: null, lat: null }) as AreaMarket;

test("only markets that change are published, and nobody is a choice too", () => {
  const all = [market(1, 7), market(2, null), market(3, 7)];
  expect(changed(all, {})).toEqual([]);
  expect(changed(all, { 1: 7, 2: 8, 3: null, 9: 1 })).toEqual([{ kind: "market", market_id: 2, dealer_id: 8 }, { kind: "market", market_id: 3, dealer_id: null }]);
});
test("a suggestion without a dealer takes nothing away", () => {
  const row = (market_id: number, dealer_id: number | null, changes: boolean) => ({ market_id, dealer_id, why: "near" as const, km: 1, changes });
  expect(suggested({ rows: [row(1, 7, true), row(2, null, true), row(3, 7, false)], without_place: [] } satisfies Suggestion)).toEqual({ 1: 7 });
});

test("a holiday is one day or a weekday, for everybody or for some", () => {
  const f = { ...formOfHoliday(), name: " Eid " };
  expect(holidayPayload({ ...f, name: "E" })).toHaveProperty("error");
  expect(holidayPayload(f)).toHaveProperty("error");
  expect(holidayPayload({ ...f, day: "2027-03-20" })).toEqual({ json: { name: "Eid", dealers: [], areas: [], day: "2027-03-20" } });
  expect(holidayPayload({ ...f, how: "week", weekday: 0, who: "dealers" })).toHaveProperty("error");
  expect(holidayPayload({ ...f, how: "week", weekday: 0, who: "areas", areas: ["u1"], dealers: [3] })).toEqual({ json: { name: "Eid", dealers: [], areas: ["u1"], weekday: 0, from_day: null, to_day: null } });
  expect(formOfHoliday({ name: "W", day: null, weekday: 0, from_day: "2027-01-01", to_day: null, dealers: [3], areas: null } as Holiday)).toMatchObject({ how: "week", weekday: 0, who: "dealers", from: "" });
});

const form = (x: Partial<PayForm> = {}): PayForm => ({ day: "2027-03-03", amount: "500", method: "cash", reference: "", note: "", to: {}, ...x });
test("a payment needs an amount, a number when it is not cash, and never gives an invoice more", () => {
  for (const x of [{ amount: "" }, { amount: "0" }, { amount: "1.234" }, { method: "bank" as const }, { to: { "2027-03-01": "x" } }, { to: { "2027-03-01": "500.01" } }]) expect(payment(form(x)), JSON.stringify(x)).toHaveProperty("error");
  expect(payment(form({ amount: "৫০০", method: "bkash", reference: " T1 ", to: { "2027-03-01": "0.1", "2027-03-02": "499.9", "2027-03-03": " " } }))).toEqual({
    json: { day: "2027-03-03", amount: 500, method: "bkash", reference: "T1", note: null, allocations: [{ day: "2027-03-01", amount: 0.1 }, { day: "2027-03-02", amount: 499.9 }] } });
});
test("open invoices come oldest first; goods and what is taken back cannot be taken back", () => {
  const e = (kind: Entry["kind"], day: string, open: number | null, reversed = false) => ({ kind, day, open, reversed }) as Entry;
  const a = { entries: [e("delivery", "3", 5), e("payment", "2", null), e("delivery", "2", 0), e("delivery", "1", 9)] } as DealerAccount;
  expect(openInvoices(a).map((x) => x.day)).toEqual(["1", "3"]);
  expect([e("payment", "1", null), e("payment", "1", null, true), e("reversal", "1", null), e("delivery", "1", 1), e("credit", "1", null)].map(canTakeBack)).toEqual([true, false, false, false, true]);
});

test("a hand-over is never more than the salesman holds", () => {
  const held = { goods: [{ product_id: 1, name: "Soap", qty: 5 }], cash: 100 };
  expect(handOver(held, {}, "")).toBe("emNothing");
  expect(handOver(held, {}, "abc")).toBe("emNothing");
  expect(handOver(held, { 1: "6" }, "")).toBe("emTooMuch");
  expect(handOver(held, { 1: "5" }, "100.01")).toBe("emTooMuch");
  expect(handOver(held, { 1: "৫" }, "100")).toEqual({ lines: [{ product_id: 1, qty: 5 }], cash: 100 });
  expect(handOver(held, {}, "40")).toEqual({ lines: [], cash: 40 });
});
test("only shops still on the list and not visited can move", () => {
  const s = (id: number, salesman_id: number | null, visited: boolean) => ({ id, name: "", phone: null, salesman_id, salesman: null, visited, deliveries: 0 });
  expect(movable({ salesman_id: 5, shops: [s(1, 5, false), s(2, 5, true), s(3, 6, false), s(4, null, false)] }).map((x) => x.id)).toEqual([1]);
});
it("needs a word for other, and every type and status has words in both languages", () => {
  expect([reportProblem("other", " "), reportProblem("other", "x"), reportProblem("tyre", "")]).toEqual(["probNeed", null, null]);
  for (const k of [...TYPES.map((x) => `emt_${x}`), ...STATUSES.map((x) => `ems_${x}`)]) expect([k in en, k in bn]).toEqual([true, true]);
  expect(STATUSES.map(emTone)).toEqual(["problem", "problem", "problem", "watch", "watch", "good"]);
});
