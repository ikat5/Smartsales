import { expect, test, type Page } from "@playwright/test";
import { bn, en } from "../src/lib/i18n";
import { SHOP_NUMBERS, openAs, type Answer } from "./fake-api";

// Stock, hand-over, returns, shop accounts and deliveries in parts. The API is faked in the browser: no login, no database.
const PRODUCTS = [
  { id: 1, name: "Lux Soap 100g", case_size: 72, store: 78, with_salesmen: 9, damaged: 1, ordered: 21, free: 66, days_left: 12.4, low: false },
  { id: 2, name: "Sunsilk Shampoo 180ml, black shine", case_size: 24, store: 2, with_salesmen: 0, damaged: 0, ordered: 6, free: -4, days_left: 1, low: true },
];
const STOCK = { tracked: true, products: PRODUCTS, salesmen: [{ id: 5, name: "Kamal", stock: [{ product_id: 1, name: "Lux Soap 100g", qty: 9 }] }, { id: 6, name: "Jamal", stock: [] }] };
const TODAY = {
  day: "2027-03-03", orders: { waiting: 4, today: 12, late: 1 }, money: { owed: 56000, due: 8200, due_shops: 3 }, returns: 2, closings: 1, new_shops: 0,
  problems: [{ salesman: "Kamal", phone: "+8801712345678", ts: "2027-03-03T05:00:00Z", what: "vehicle", note: "Flat tyre near the bridge" }],
  salesmen: [{ name: "Kamal", market: "Colony Bazar", checked_in_at: "2027-03-03T03:00:00Z", ended: false, shops: 14, visited: 6 }, { name: "Jamal", market: null, checked_in_at: null, ended: false, shops: 0, visited: 0 }],
  stock: { tracked: true, low: ["Sunsilk Shampoo 180ml, black shine"] }, plan_saved: false, plan_auto_at: "2027-03-03T15:00:00Z",
};
const entry = (id: number, kind: string, debit: number, credit: number | null, balance: number, x = {}) => ({ kind, id, day: "2027-03-01", order_no: null, debit, credit, method: null, note: null, reversed: false, salesman: null, balance, ...x });
const ACCOUNT = { id: 7, name: "Rahim Store", phone: "+8801712345678", owed: 3000, promised_day: "2027-03-09", unknown: 0,
  entries: [entry(3, "payment", 0, 500, 3000, { method: "bkash", salesman: "Kamal" }), entry(1, "delivery", 3000, 1500, 3500, { order_no: "270301-1" }), entry(2, "older_due", 2000, 0, 2000)] };
const CLOSING = { id: 3, day: "2027-03-03", salesman: "Kamal", submitted_at: "2027-03-03T12:00:00Z", cash_expected: 1500, cash_counted: 1450, note: "Bus fare", accepted_at: null, dealer_note: null,
  stock: [{ product_id: 1, name: "Lux Soap 100g", expected: 9, counted: 8 }] };
const RETURN = { id: 4, day: "2027-03-02", shop: "Rahim Store", product: "Lux Soap 100g", qty: 3, reason: "damaged", note: null, status: "requested", decision: null, credit: null, decision_note: null, price: 100 };
const ORDER = {
  id: 1, order_no: "270301-1", order_day: "2027-03-01", delivery_day: "2027-03-02", status: "placed", dealer_id: 1, salesman_id: 5, salesman_name: "Kamal", shop_id: 7, shop_name: "Rahim Store", shop_owner: null,
  shop_phone: null, route_id: 1, route_name: "R1", market_name: "Colony", ordered_qty: 10, delivered_qty: 0, ordered_total_value: 1000, delivered_total_value: 0, collected_amount: null, delivery: null, returns: [],
  source_tag: "real", channel: "salesman", confirmed_how: null, rest_open: false, trips: [],
  lines: [{ product_id: 1, product_name: "Lux Soap 100g", sku: "L", qty: 10, unit_price: 100, delivered_qty: null }],
};
test.use({ permissions: ["geolocation"], geolocation: { latitude: 24.8949, longitude: 91.8687 } });
type Sent = { path: string; body: Record<string, unknown> };

const answer = (sent: Sent[], over: Record<string, unknown> = {}): Answer => (url, r) => {
  const p = url.pathname.replace("/api", "");
  if (r.request().method() === "POST") {
    if (p !== "/field/sr/phone") sent.push({ path: p, body: r.request().postDataJSON() }); // that one only tells how much waits
    return over[`POST ${p}`] ?? { owed: 0, ok: true };
  }
  return over[p] ?? {
    "/trade/dealer/today": TODAY, "/trade/dealer/stock": STOCK, "/trade/dealer/shop-accounts": [SHOP_NUMBERS], "/trade/dealer/shops": [{ id: 7, name: "Rahim Store", phone: null, market: "Colony Bazar" }], "/trade/dealer/shops/7/account": ACCOUNT,
    "/trade/inbox": { day: "2027-03-02", count: 0, total: 0, markets: [] }, "/trade/dealer/closings": [CLOSING], "/trade/dealer/returns": [RETURN], "/trade/dealer/products": [{ id: 1, name: "Lux Soap 100g", price: 100, case_size: 72 }],
    "/trade/dealer/orders": { orders: [ORDER], return_reasons: ["damaged"] }, "/shops/me/account": ACCOUNT, "/shops/tasks": { checklist: ["shop_exists", "owner_met"], shop_types: ["grocery"], tasks: [] }, "/shops/me/returns": { reasons: [], returns: [{ ...RETURN, status: "approved", decision: "credit", credit: 300 }] },
    "/shops/me/products": [{ id: 1, name: "Lux Soap 100g", price: 100, mrp: null, category: null, case_size: 72, source_tag: "real" }],
    "/field/sr/closing": { cash: 1500, other: { bkash: 200 }, stock: [{ product_id: 1, name: "Lux Soap 100g", qty: 9 }], last: null },
    "/field/sr/orders/1": { id: 1, order_no: "270301-1", shop: "Rahim Store", status: "placed", rest_open: false, return_reasons: ["damaged"], lines: [{ ...ORDER.lines[0], left: 10 }] },
  }[p];
};

async function open(page: Page, role: "dealer" | "sr" | "shop", path: string, sent: Sent[] = [], over = {}, lang = "en") {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(([r, l]) => {
    localStorage.setItem("ss_lang", l);
    Object.defineProperty(navigator, "permissions", { value: { query: async () => ({ state: "granted", addEventListener() {}, removeEventListener() {} }) } });
    const set = localStorage.setItem.bind(localStorage); // the dealer pages need the dealer's id
    Storage.prototype.setItem = function (k: string, v: string) { set(k, k === "ss_me" && r === "dealer" ? JSON.stringify({ ...JSON.parse(v), dealer_id: 1 }) : v); };
  }, [role, lang]);
  await openAs(page, role, path, answer(sent, over));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("every new page fits 360 px in both languages", async ({ page }) => {
  for (const lang of ["bn", "en"]) {
    for (const [role, path, seen] of [
      ["dealer", "/dealer", "waiting"], ["dealer", "/dealer/stock", "stock-row"], ["dealer", "/dealer/account", "shop-row"], ["dealer", "/dealer/account?shop=7", "entry"], ["dealer", "/dealer/account/order?shop=7", "product-row"],
      ["dealer", "/dealer/closings", "closing"], ["dealer", "/dealer/returns", "decide"], ["sr", "/sr/closing", "book-cash"], ["sr", "/sr/deliver?order=1", "delivery-form-1"], ["shop", "/shop/account", "entry"], ["shop", "/shop", "tile"], ["shop", "/shop/goods", "product-row"], ["sr", "/sr", "tile"], ["sr", "/sr/verify/new", "register-send"],
    ] as const) {
      await open(page, role, path, [], {}, lang);
      await expect(page.getByTestId(seen).first()).toBeVisible();
      await fits(page);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${lang}${path.replace(/\W+/g, "-")}.png`, fullPage: true });
    }
  }
});

test("today shows only what waits, each line with its page", async ({ page }) => {
  await open(page, "dealer", "/dealer");
  await expect(page.getByTestId("waiting")).toHaveCount(7); // no new shops, so no line for them
  await expect(page.getByTestId("waiting").filter({ hasText: en.tdDue })).toContainText("3 shops, ৳ 8,200");
  await expect(page.getByTestId("plan-state")).toHaveText(en.tdPlanOpen);
  await page.getByTestId("waiting").filter({ hasText: en.tdReturns }).click();
  await expect(page).toHaveURL(/\/dealer\/returns$/);
});

test("the dealer gives goods to a salesman; an empty box is not a zero", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "dealer", "/dealer/stock", sent);
  await page.getByTestId("stock-write").click();
  await page.getByTestId("stock-kind").selectOption("issue");
  await page.getByTestId("stock-qty").first().fill("৩০");
  await page.getByTestId("stock-save").click();
  await expect(page.getByRole("alert").filter({ hasText: en.stNeedMan })).toBeVisible();
  await page.getByTestId("stock-man").selectOption("5");
  await page.getByTestId("stock-save").click();
  await expect(page.getByTestId("stock-form")).toBeHidden();
  expect(sent).toEqual([{ path: "/trade/dealer/stock", body: { kind: "issue", lines: [{ product_id: 1, qty: 30 }], salesman_id: 5, note: null, client_key: expect.any(String) } }]);
});

test("an order nobody confirmed warns the dealer; too little stock offers goods that come later", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "dealer", "/dealer/orders", sent, { "/trade/dealer/orders": { orders: [{ ...ORDER, status: "requested" }], return_reasons: [] }, "/trade/dealers/1": { id: 1, code: "D1", name: "Rahman", area: null, phone: null, address: null, markets: [], logins: [] } });
  await page.route("**/orders/1/accept", (r) => { sent.push({ path: "accept", body: r.request().postDataJSON() }); return r.fulfill(sent.length === 1 ? { status: 409, json: { detail: "Not enough free stock: Lux" } } : { json: ORDER }); });
  await page.getByTestId("order").first().click();
  await expect(page.getByTestId("not-agreed")).toHaveText(en.agreedNone);
  await page.getByTestId("answer-accept").click();
  await page.getByTestId("answer-later").click();
  await expect.poll(() => sent.map((s) => s.body.later)).toEqual([false, true]);
});

test("a delivery in parts asks when the rest comes", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/deliver?order=1", sent);
  await expect(page.getByTestId("next-day-1")).toBeHidden();
  await page.getByTestId("delivered-qty-1").fill("6");
  await page.getByTestId("next-day-1").fill("2035-03-05");
  await page.getByTestId("collected-amount-1").fill("500");
  await page.getByTestId("method-1").selectOption("bkash");
  await page.getByTestId("submit-delivery-1").click();
  await page.waitForURL("**/sr/shops");
  expect(sent[0]).toMatchObject({ path: "/field/sr/orders/1/deliver", body: { collected_amount: 500, method: "bkash", next_day: "2035-03-05", lines: [{ product_id: 1, delivered_qty: 6, returned_qty: 0 }] } });
});

test("a failed delivery keeps the reason", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/deliver?order=1", sent);
  await page.getByText(en.notDelivered).click();
  await page.getByTestId("failed-why").selectOption("failOwnerAway");
  await page.getByTestId("failed-save").click();
  await page.waitForURL("**/sr/shops");
  expect(sent[0]).toMatchObject({ path: "/field/sr/orders/1/failed", body: { reason: en.failOwnerAway, next_day: null } });
});

test("the salesman counts everything, and explains a difference", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/closing", sent, {}, "bn");
  await expect(page.getByTestId("book-cash")).toHaveText("৳ ১,৫০০");
  const send = page.getByTestId("closing-send"), alert = (text: string) => page.getByRole("alert").filter({ hasText: text });
  await send.click();
  await expect(alert(bn.clNeedCount)).toBeVisible();
  await page.getByTestId("cash-counted").fill("১৪৫০");
  await page.getByTestId("goods-counted").fill("8");
  await send.click();
  await expect(alert(bn.clNeedNote)).toBeVisible();
  await page.getByTestId("closing-note").fill("বাস ভাড়া");
  await send.click();
  await expect(page.getByText(bn.clSent)).toBeVisible();
  expect(sent).toEqual([{ path: "/field/sr/closing", body: { cash: 1450, stock: [{ product_id: 1, qty: 8 }], note: "বাস ভাড়া" } }]);
});

test("the dealer accepts a hand-over, decides a return and takes a wrong payment back", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "dealer", "/dealer/closings", sent);
  await expect(page.getByTestId("closing")).toContainText(en.clDiffers);
  await page.getByTestId("closing-accept").click();
  await expect.poll(() => sent.length).toBe(1);
  await page.goto("/dealer/returns");
  await page.getByTestId("ret-refuse").click();
  await expect(page.getByRole("alert").filter({ hasText: en.retNeedNote })).toBeVisible();
  await page.getByTestId("ret-take").click();
  await expect.poll(() => sent.length).toBe(2);
  await page.goto("/dealer/account?shop=7");
  await expect(page.getByTestId("reverse")).toHaveCount(2); // the payment and the older due, not the delivery
  await page.getByTestId("reverse").first().click();
  await page.getByTestId("reverse-note").fill("typing mistake");
  await page.getByTestId("reverse-save").click();
  await expect.poll(() => sent.map((s) => s.path)).toEqual(["/trade/dealer/closings/3/accept", "/trade/dealer/returns/4/decide", "/trade/dealer/ledger/3/reverse"]);
  expect(sent[1].body).toMatchObject({ approve: true, condition: "damaged", decision: "credit", credit: null });
});

test("the shop cancels an order that waits, after one more question", async ({ page }) => {
  const sent: Sent[] = [];
  const order = { id: 9, order_no: "270303-9", order_day: "2027-03-03", delivery_day: "2027-03-04", status: "requested", dealer: null, dealer_phone: null, own: true, total: 100, source_tag: "real", lines: [], events: [] };
  const track = (o: object) => ({ order: o, salesman: null, before: null, live: null, way: null, shop: null }), placed = { ...order, id: 8, status: "placed" };
  await open(page, "shop", "/shop/orders/track?order=8", sent, { "/shops/me/orders/8/track": track(placed) });
  await expect(page.getByTestId("track-steps")).toBeVisible();
  await expect(page.getByTestId("cancel-order")).toHaveCount(0); // the dealer accepted it
  await open(page, "shop", "/shop/orders", sent, { "/shops/me/orders": [order, placed], "/shops/me/orders/9/track": track(order) });
  await page.getByTestId("shop-order").first().click();
  await page.getByTestId("cancel-order").click();
  expect(sent).toEqual([]);
  await page.getByTestId("cancel-yes").click();
  await expect.poll(() => sent.map((s) => s.path)).toEqual(["/shops/me/orders/9/cancel"]);
});

test("a problem on the way goes to the dealer", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/me", sent, { "/field/sr/today": { name: "Kamal", market: "Colony Bazar", attendance: null }, "/field/sr/route-map": { demo: false, market: { name: "Colony Bazar", fence: null }, shops: [], path: [] } });
  await page.getByTestId("to-emergency").click();
  await page.getByTestId("problem-what").selectOption("tyre");
  await page.getByTestId("answer-yes").click();
  await page.getByTestId("problem-note").fill("Flat tyre");
  await page.getByTestId("problem-send").click();
  await expect(page.getByText(en.probSent)).toBeVisible();
  expect(sent).toEqual([{ path: "/field/sr/emergencies", body: { type: "tyre", note: "Flat tyre", can_continue: true, needs: "none", photos: [], client_key: expect.any(String), here: { lon: 91.8687, lat: 24.8949, accuracy: expect.any(Number), phone_at: expect.any(String) } } }]);
});
