import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/lib/i18n";
import type { Role } from "../src/lib/nav";
import { SHOP_NUMBERS, openAs, type Answer } from "./fake-api";

// The full distribution workflow (J1 to J18) on the screens. The API is faked in the browser: no login, no database.
test.use({ viewport: { width: 360, height: 740 }, permissions: ["geolocation"], geolocation: { latitude: 24.9, longitude: 91.87 } });
type Sent = { path: string; body: Record<string, unknown> };
const day = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

async function open(page: Page, role: Role, path: string, gets: Record<string, unknown>, sent: Sent[] = [], post: Answer = () => ({ ok: true })) {
  await page.addInitScript((r) => {
    localStorage.setItem("ss_lang", "en");
    const set = localStorage.setItem.bind(localStorage);
    Storage.prototype.setItem = function (k: string, v: string) { set(k, k === "ss_me" && r === "dealer" ? JSON.stringify({ ...JSON.parse(v), dealer_id: 1 }) : v); };
  }, role);
  await openAs(page, role, path, (u, r) => {
    const p = u.pathname.replace("/api", "");
    if (r.request().method() === "GET") return gets[p];
    if (p === "/field/sr/phone" || p === "/field/sr/ping" || p.startsWith("/news")) return { ok: true };
    sent.push({ path: p, body: r.request().headers()["content-type"]?.includes("json") ? r.request().postDataJSON() : {} });
    return post(u, r) ?? { ok: true };
  });
}

const product = (id: number, name: string, x = {}) => ({ id, name, picture: null, case_size: 24, price: 50, store: 100, with_salesmen: 10, free: 90, coming: 0, ordered: 20, delivered_today: 4, days_left: 9, suggested: 0, suggested_qty: 0, state: "ok",
  ordered_amount: 1000, store_amount: 5000, with_salesmen_amount: 500, suggested_qty_amount: 0, ...x });
const PO = { id: 3, asked_at: `${day(-2)}T05:00:00Z`, status: "sent", note: null, answer: null, challan_no: "C-3", sent_day: day(-1), expected_day: day(1), total: 12000, approved_total: 12000, complete: false,
  lines: [{ product_id: 2, name: "Tea", cartons: 10, approved: 10, price: 1200, case_size: 24, received: 100, remaining: 140 }] };

test("the dealer sees demand and stock on the order page and puts goods in the one cart", async ({ page }) => {
  await open(page, "dealer", "/dealer/orders", { "/trade/dealer/orders": { orders: [], return_reasons: [] }, "/trade/dealer/company-orders": [PO],
    "/trade/dealer/board": { tracked: true, cover_days: 14, products: [product(1, "Soap"), product(2, "Tea", { store: 0, free: -5, state: "out", suggested: 3, suggested_qty: 72, suggested_qty_amount: 3600 })] } });
  const rows = page.getByTestId("board-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Tea"); // what is out comes first
  await expect(rows.first()).toContainText("3,600");
  await fits(page);
  await page.getByTestId("tab-pending").click();
  await expect(page.getByTestId("company-order").first()).toContainText("140");
  await fits(page);
});

const planShop = (id: number, more = {}) => ({ id, name: `Shop ${id}`, phone: null, market_id: 1, market: "Colony", owed: 0, promised_day: null, reasons: [], visited: false, ...more });
const plan = (more = {}) => ({ day: day(1), status: "suggested", auto_at: null, open: true, opens_at: `${day(0)}T22:00:00+06:00`, markets: [{ id: 1, name: "Colony", closed_days: [], haat_days: [], ready: true }],
  salesmen: [{ id: 1, name: "Karim", checked_in: false, leave: null, market_id: 1, shops: [planShop(7)] }, { id: 2, name: "Jamal", checked_in: false, leave: "Sick", market_id: null, shops: [] }], rest: [planShop(9, { owed: 800, reasons: [{ code: "owes" }] })], ...more });

test("before ten in the evening the next route is closed; a reason opens it and goes with the plan", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "dealer", "/dealer/plan", { "/trade/dealer/day-plan": plan({ open: false }), "/trade/dealer/shop-accounts": [{ ...SHOP_NUMBERS, id: 9 }] }, sent, () => ({ ...plan(), status: "confirmed" }));
  await page.route("**/day-plan?day=" + day(0), (r) => r.fulfill({ json: plan({ day: day(0) }) }));
  await page.getByTestId("box-next").click();
  await expect(page.getByTestId("not-open")).toContainText("10:00 PM");
  await expect(page.getByTestId("plan-save")).toHaveCount(0);
  await page.getByText(en.nrEarly, { exact: true }).first().click();
  await page.getByTestId("early-why").fill("Strike tomorrow morning");
  await page.getByTestId("early-go").click();
  // a shop that owes money has no salesman: publishing asks first
  await expect(page.getByTestId("uncovered")).toBeVisible();
  await page.getByTestId("plan-save").click();
  await expect(page.getByTestId("coverage")).toContainText("Shop 9");
  expect(sent).toEqual([]);
  await fits(page);
  await page.getByTestId("coverage").getByText(en.reqOpen).click();
  await expect(page.getByTestId("assign-2")).toHaveCount(0); // on leave
  await page.getByTestId("assign-1").click();
  await expect(page.getByTestId("uncovered")).toHaveCount(0);
  await page.getByTestId("plan-save").click();
  await expect.poll(() => sent).toEqual([{ path: "/trade/dealer/day-plan", body: { day: day(1), salesmen: [{ salesman_id: 1, market_id: 1, shop_ids: [7, 9] }], early_reason: "Strike tomorrow morning" } }]);
});

test("new shops: every sign-up shows with its last sign-in, also one without a mobile number", async ({ page }) => {
  const req = (id: number, x = {}) => ({ id, shop_name: `New ${id}`, owner_name: "Rahim", phone: "+8801712345678", address: "Main Road", shop_type: "grocery", lon: 91.87, lat: 24.9, status: "pending", market_id: 1, market: "Colony", dealer: "D1", salesman: null, salesman_id: null, due_day: null, area: "Ward 1", photos: [],
    created_at: `${day(-3)}T05:00:00Z`, last_login_at: `${day(0)}T05:00:00Z`, last_order_day: null, ...x });
  await open(page, "dealer", "/dealer/shops", { "/shops/applications": [req(1), req(2, { status: "approved", phone: null, last_login_at: null, last_order_day: day(-1) })] });
  await expect(page.getByTestId("request-days")).toHaveCount(2);
  await expect(page.getByTestId("request-days").first()).toContainText("Signed in");
  await expect(page.getByRole("main")).toContainText(en.nsNoPhone);
  await page.getByTestId("tab-new").click();
  await expect(page.getByTestId("request-days")).toHaveCount(1);
  await fits(page);
});

const goods = (x = {}) => ({ product_id: 1, name: "Soap", price: 50, before: 0, received: 30, normal: 20, extra: 10, delivered: 22, normal_delivered: 20, extra_delivered: 2, handed_back: 0, lost: 0, remaining: 8,
  normal_amount: 1000, extra_amount: 500, delivered_amount: 1100, normal_delivered_amount: 1000, extra_delivered_amount: 100, remaining_amount: 400, handed_back_amount: 0, ...x });
const BACK = { id: 4, day: day(0), shop: "Rahim Store", product: "Tea", qty: 3, reason: "damaged", note: null, status: "requested", decision: null, credit: null, decision_note: null, price: 40, amount: 120, collected_at: `${day(0)}T05:00:00Z`, handed_at: null, salesman: "Kamal", paid: "yes" };
const CLOSING = { cash: 600, other: { bkash: 300 }, stock: [{ product_id: 1, name: "Soap", qty: 8 }], last: null,
  today: { collected: 900, submitted: 0, goods: [goods()], returns: [BACK], ended_at: null, closed: false, missed: [{ id: 8, name: "Hazi Store", reason: null, note: null }] } };

test("one page hands over goods, money, returned goods and the reasons; there is no finish-day button", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/day-end", { "/field/sr/closing": CLOSING }, sent, () => ({ ...CLOSING, last: { id: 1, accepted_at: null } }));
  await expect(page).toHaveURL(/\/sr\/closing$/); // the old address
  await expect(page.getByTestId("dgNormal")).toContainText("Received 20 · delivered 20 · left 0");
  await expect(page.getByTestId("dgExtra")).toContainText("Received 10 · delivered 2 · left 8");
  await expect(page.getByTestId("money-of-day")).toContainText("900");
  await expect(page.getByTestId("return-row")).toContainText("Tea");
  await expect(page.getByText(en.finishDay, { exact: true })).toHaveCount(0);
  await page.getByTestId("cash-counted").fill("600");
  await page.getByTestId("goods-counted").fill("7");
  await expect(page.getByTestId("goods-gap")).toContainText("1");
  await page.getByTestId("goods-counted").fill("8");
  await expect(page.getByTestId("goods-gap")).toHaveCount(0);
  await page.getByTestId("closing-send").click();
  await expect(page.getByRole("alert").filter({ hasText: "Hazi Store" })).toBeVisible();
  await page.getByTestId("missed-shop").click();
  await page.getByText(en.miss_rain).click();
  await fits(page);
  await page.getByTestId("closing-send").click();
  await expect.poll(() => sent).toEqual([{ path: "/field/sr/closing", body: { cash: 600, stock: [{ product_id: 1, qty: 8 }], note: null, reasons: [{ shop_id: 8, reason: "rain", note: null }] } }]);
});

test("the day is over once the dealer accepted", async ({ page }) => {
  await open(page, "sr", "/sr/closing", { "/field/sr/closing": { ...CLOSING, cash: 0, other: {}, stock: [], today: { ...CLOSING.today, closed: true, missed: [], returns: [] } } });
  await expect(page.getByTestId("day-ended")).toHaveText(en.hiEnded);
  await expect(page.getByTestId("closing-send")).toHaveCount(0);
});

const stop = { id: 7, name: "Rahim Store", owner_name: null, phone: "+8801712345678", address: "12 Main Road", seq: 1, visit_id: null, status: null, owed: 1000, promised_day: day(2), reasons: [], orders: [], lon: 91.87, lat: 24.9 };
const ROUTE = { "/field/sr/routes": { market: { id: 1, name: "Colony" }, routes: [{ id: 1, name: "R", shops: [stop] }] }, "/field/sr/today": { name: "Kamal", market: "Colony", attendance: { status: "on_time", checked_in_at: `${day(0)}T03:00:00Z`, distance_m: 5 }, ended_at: null }, "/field/sr/route-map": { demo: false, market: null, shops: [], path: [] } };

test("a payment keeps the reference and gives a receipt with what is left", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/collect?shop=7", ROUTE, sent, () => ({ owed: 400, promised_day: null, receipt: { id: 55, at: `${day(0)}T05:00:00Z`, paid: 600, method: "bkash", reference: "TRX9A" } }));
  await page.getByText("bKash", { exact: true }).first().click();
  await page.getByTestId("pay-ref").fill("TRX9A");
  for (const k of ["6", "0", "0"]) await page.getByRole("button", { name: k, exact: true }).click();
  await page.getByTestId("pay-save").click();
  const slip = page.getByTestId("receipt");
  for (const x of ["55", "Rahim Store", "TRX9A", "1,000", "600", "400"]) await expect(slip).toContainText(x);
  expect(sent[0]).toMatchObject({ path: "/field/sr/shops/7/payment", body: { paid: 600, method: "bkash", reference: "TRX9A" } });
  await fits(page);
});

test("the salesman takes goods back at the shop; the day shows both boxes of goods", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/shops", { ...ROUTE, "/field/sr/closing": CLOSING, "/field/sr/shops/7/returns": [{ ...BACK, collected_at: null }] }, sent);
  await expect(page.getByTestId("day-goods")).toContainText("Soap");
  await expect(page.getByTestId("shop-row")).toContainText("12 Main Road");
  await expect(page.getByText(en.finishDay, { exact: true })).toHaveCount(0);
  await fits(page);
  await page.goto("/sr/shops/visit?shop=7");
  await page.getByTestId("take-4").click();
  await expect.poll(() => sent.map((s) => s.path)).toEqual(["/field/sr/returns/4/collect"]);
  await fits(page);
});

test("without a route the daily page says exactly that, in Bangla", async ({ page }) => {
  await open(page, "sr", "/sr/shops", { "/field/sr/today": { name: "Kamal", market: null, attendance: null }, "/field/sr/route-map": { demo: false, market: null, shops: [], path: [] } });
  await page.evaluate(() => localStorage.setItem("ss_lang", "bn"));
  await page.addInitScript(() => localStorage.setItem("ss_lang", "bn"));
  await page.reload();
  await expect(page.getByTestId("no-shops")).toContainText("আজকের জন্য কোনো রুট অ্যাসাইন করা হয়নি।");
});

test("order lists: what is new, what is left after a part delivery", async ({ page }) => {
  const o = (id: number, x = {}) => ({ id, order_no: `n-${id}`, shop_id: 7, shop: "Rahim Store", market: "Colony", status: "requested", rest_open: false, channel: "shop_app", mine: false, order_day: day(0), delivery_day: day(1), total: 1000, delivered_total: 0, pending_qty: 20, pending_total_value: 1000, cancelled_qty: 0, cancelled_total_value: 0,
    lines: [{ product_id: 1, name: "Soap", qty: 20, unit_price: 50, delivered_qty: null, pending_qty: 20 }], ...x });
  await open(page, "sr", "/sr/orders", { ...ROUTE, "/field/sr/day-orders": [o(1), o(2, { status: "part_delivered", rest_open: true, order_day: day(-2), delivered_total: 750, pending_qty: 5, pending_total_value: 250, lines: [{ product_id: 1, name: "Soap", qty: 20, unit_price: 50, delivered_qty: 15, pending_qty: 5 }] }), o(3, { status: "cancelled", order_day: day(-1), pending_qty: 0 })] });
  await page.getByTestId("tab-part").click();
  await expect(page.getByTestId("sr-order")).toHaveCount(1);
  await expect(page.getByTestId("sr-order")).toContainText("15 of 20 delivered");
  await expect(page.getByTestId("order-left")).toHaveText("5 pieces left, ৳ 250");
  await page.getByTestId("tab-gone").click();
  await expect(page.getByTestId("sr-order")).toContainText("n-3");
  await fits(page);
});

test("a shop without a mobile number: a like-named shop nearby asks for a second yes", async ({ page }) => {
  let n = 0;
  await open(page, "sr", "/sr/verify/new", { "/shops/tasks": { checklist: ["shop_exists"], shop_types: ["grocery"], tasks: [] } });
  await page.route("**/shops/tasks/new", (r) => r.fulfill(n++ ? { status: 201, json: { id: 1 } } : { status: 428, json: { detail: "A shop with a similar name is near: Rahim Store." } }));
  await page.getByLabel(en.fShopName).fill("Rahim Shop");
  await page.getByLabel(en.fOwner).fill("Rahim");
  await page.getByLabel(en.address).fill("12 Main Road");
  await page.getByLabel(en.fType).selectOption("grocery");
  await page.getByTestId("no-phone").check();
  await expect(page.getByLabel(en.fMobile, { exact: true })).toHaveCount(0);
  await page.getByTestId("check-shop_exists").getByText(en.answerYes).click();
  await page.getByTestId("photo-input").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") });
  await page.getByTestId("register-send").click();
  await expect(page.getByText("A shop with a similar name is near")).toBeVisible();
  await fits(page);
  await page.getByTestId("like-shop").click();
  await page.waitForURL("**/sr/verify");
  expect(n).toBe(2);
});

test("my month: a graph for each measure, and an earlier month starts its own numbers", async ({ page }) => {
  await open(page, "sr", "/sr/month", {});
  await expect(page.getByTestId("month-sums")).toContainText("80%");
  await page.getByTestId("metric-collected").click();
  await expect(page.getByTestId("days-graph")).toContainText("900");
  const asked = page.waitForRequest(/month-days\?month=/);
  await page.getByTestId("month-before").click();
  expect((await asked).url()).toContain(day(-new Date(`${day(0)}T00:00:00Z`).getUTCDate()).slice(0, 7));
  await expect(page.getByTestId("month-product")).toHaveCount(0);
  await fits(page);
});

test("the shop owner sees who wrote an order and what still comes", async ({ page }) => {
  const own = { id: 9, order_no: "n-9", order_day: day(-1), delivery_day: day(1), status: "part_delivered", dealer: "D1", dealer_phone: null, own: true, total: 1000, source_tag: "real", rest_open: true, delivered_total: 750, pending_qty: 5, pending_total_value: 250, lines: [{ product_id: 1, name: "Soap", qty: 20, unit_price: 50, delivered_qty: 15 }], events: [] };
  await open(page, "shop", "/shop/orders", { "/shops/me/orders": [own, { ...own, id: 8, own: false, delivered_total: 0, status: "requested", rest_open: false }] });
  await expect(page.getByTestId("order-source")).toHaveText([en.shFromApp, en.bySalesman]);
  await expect(page.getByTestId("order-left")).toHaveText("5 pieces left, ৳ 250");
  await fits(page);
});
