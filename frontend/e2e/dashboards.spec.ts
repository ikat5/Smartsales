import { expect, test, type Page } from "@playwright/test";
import { bn, en } from "../src/lib/i18n";
import { openAs } from "./fake-api";

// The first pages with boxes, the daily work page, orders for a shop and past days. The API is faked in the browser.
test.use({ viewport: { width: 360, height: 780 }, permissions: ["geolocation"], geolocation: { latitude: 24.8949, longitude: 91.8687 } });
const at = { status: "on_time", checked_in_at: "2026-12-20T03:05:00Z", distance_m: 5 };
const today = (more: object = {}) => ({ name: "Kamal Hossain", market: "Colony Bazar", attendance: null, ended_at: null, ...more });
const order = { id: 3, order_no: "261220-3", status: "placed", rest_open: false, channel: "shop_app", delivery_day: "2026-12-20", total: 1240, items: [{ name: "Soap", qty: 12 }, { name: "Tea", qty: 6 }] };
const PLAN = { market: { id: 1, name: "Colony Bazar" }, routes: [{ id: 1, name: "R", shops: [{ id: 7, name: "Rahim Store", owner_name: "Rahim", seq: 1, visit_id: null, status: null, orders: [order], owed: 500 }, { id: 8, name: "Karim Store", owner_name: null, seq: 2, visit_id: null, status: null, orders: [] }] }] };
const place = (id: number, name: string, lon: number) => ({ id, name, lon, lat: 24.9, area: null, visited: false, visited_at: null });
const MAP = { demo: false, market: { name: "Colony Bazar", fence: null }, shops: [place(7, "Rahim Store", 91.87), place(8, "Karim Store", 91.88)], path: [] };
const DAYS = Array.from({ length: 28 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 23 + i)).toISOString().slice(0, 10), planned: 6, visited: i % 7, orders: 1, sold: i * 1000, collected: 100 }));
const SHOPS = [{ id: 7, name: "Rahim Store", owner_name: "Rahim", phone: "+8801711000001", closed: false, market: "Colony", owed: 500, credit_limit: 700 }, { id: 9, name: "Mina Store", owner_name: null, phone: null, closed: false, market: "Bandar", owed: null, credit_limit: null }];
const GOODS = [{ id: 1, name: "Soap", price: 100, case_size: 12 }, { id: 2, name: "Tea", price: 50, case_size: null }];
type Fakes = Record<string, unknown>;
const sr = (more: Fakes = {}): Fakes => ({ "/field/sr/today": today(), "/field/sr/route-map": MAP, "/field/sr/routes": PLAN, "/field/sr/history": { days: DAYS }, "/field/sr/shops": SHOPS, "/field/sr/products": GOODS,
  "/field/sr/directions": { km: 1.2, minutes: 3, kind: "road", path: [[91.8687, 24.8949], [91.87, 24.9]] }, ...more });
const english = (page: Page) => page.addInitScript(() => localStorage.setItem("ss_lang", "en"));
const open = async (page: Page, role: "sr" | "dealer" | "shop", to: string, fakes: Fakes, sent: unknown[] = []) => {
  await openAs(page, role, to, (u, r) => {
  const p = u.pathname.replace("/api", "");
  if (r.request().method() === "POST" && p.endsWith("/orders")) { sent.push([p, r.request().postDataJSON()]); return { id: 5, order_no: "261220-5", status: "requested", total: 200, lines: [], events: [] }; }
  if (p === "/field/sr/history" && fakes[p]) return { days: DAYS.slice(-Number(u.searchParams.get("days"))) };
  return fakes[p];
  });
  if (role !== "dealer") return;
  await page.addInitScript(() => localStorage.setItem("ss_me", JSON.stringify({ ...JSON.parse(localStorage.getItem("ss_me")!), dealer_id: 1 })));
  await page.reload();
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("after sign-in the salesman sees boxes in Bangla and the graph, and a box opens its page", async ({ page }) => {
  await open(page, "sr", "/sr", sr());
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kamal Hossain");
  await expect(page.getByTestId("work-state")).toHaveText(bn.workNot);
  await expect(page.getByTestId("start-work")).toHaveCount(0);
  await expect(page.getByTestId("tile")).toHaveCount(8);
  await expect(page.getByTestId("tile").first()).toHaveText(bn.dailyWork);
  await page.getByTestId("tiles-more").click();
  await expect(page.getByTestId("tile")).toHaveCount(9); // finishing the day is no button any more
  await expect(page.getByTestId("chart-bar")).toHaveCount(7);
  await page.getByTestId("chart-bar").nth(3).click();
  await expect(page.getByTestId("chart-now")).toContainText("৬টির মধ্যে ৩টি দোকান");
  await fits(page);
  await page.getByTestId("tile").first().click();
  await expect(page).toHaveURL(/\/sr\/shops$/);
});

test("daily work: date, map, orders of each shop; End work comes after the start", async ({ page }) => {
  await english(page);
  const fakes = sr();
  await open(page, "sr", "/sr/shops", fakes);
  await expect(page.getByTestId("map")).toBeVisible();
  await expect(page.getByTestId("day-pill")).toContainText(/\w+day, \d+ \w+/);
  await expect(page.getByTestId("shop-row")).toHaveCount(2);
  await expect(page.getByTestId("stop-order")).toContainText("Soap × 12, Tea × 6");
  await expect(page.getByTestId("check-in")).toHaveText(en.startWork);
  await expect(page.getByTestId("end-work")).toHaveCount(0);
  fakes["/field/sr/today"] = today({ attendance: at });
  await page.reload();
  await expect(page.getByTestId("end-work")).toHaveText(en.endWork);
  await expect(page.getByTestId("check-in")).toHaveCount(0);
  await fits(page);
});

test("without shops from the dealer the daily page says so", async ({ page }) => {
  await open(page, "sr", "/sr/shops", sr({ "/field/sr/today": today({ market: null }), "/field/sr/route-map": { ...MAP, market: null, shops: [] }, "/field/sr/routes": { market: null, routes: [] } }));
  await expect(page.getByTestId("no-shops")).toContainText(bn.noRouteToday);
  await expect(page.getByTestId("check-in")).toHaveCount(0);
  await expect(page.getByTestId("end-work")).toHaveCount(0);
  await fits(page);
});

test.describe("inside the Android app 1.6", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 15; wv) Chrome/140 Mobile SalesgateApp/1.6" });
  test("the page starts and ends the work of the app", async ({ page }) => {
    await english(page);
    await page.addInitScript(() => {
      const w = window as unknown as { app: { state: string; busy: boolean; text: string }; calls: string[]; SalesgateApp: object };
      w.app = { state: "idle", busy: false, text: "কাজ শুরু হয়নি · Not working" };
      w.calls = [];
      w.SalesgateApp = { work: () => JSON.stringify(w.app), startWork: () => w.calls.push("start"), stopWork: () => w.calls.push("stop") };
    });
    const fakes = sr();
    await open(page, "sr", "/sr/shops", fakes);
    await expect(page.getByTestId("app-work")).toHaveText("Not working");
    await expect(page.getByTestId("end-work")).toHaveCount(0);
    await page.getByTestId("start-work").click();
    fakes["/field/sr/today"] = today({ attendance: at });
    await page.evaluate(() => { const w = window as unknown as { app: object }; w.app = { state: "on", busy: false, text: "চালু · Location is on" }; dispatchEvent(new Event("ss_work")); });
    await page.getByTestId("end-work").click();
    await expect(page.getByTestId("start-work")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { calls: string[] }).calls)).toEqual(["start", "stop"]);
    fakes["/field/sr/today"] = today({ attendance: at, ended_at: "2026-12-20T09:00:00Z" });
    await page.evaluate(() => { const w = window as unknown as { app: object }; w.app = { state: "idle", busy: false, text: "" }; dispatchEvent(new Event("ss_work")); });
    await expect(page.getByTestId("work-ended")).toBeVisible();
    await expect(page.getByTestId("start-work")).toHaveText(en.startAgain);
    await expect(page.getByTestId("end-work")).toHaveCount(0);
  });
});

test("the salesman finds a shop and orders for it; a second try is the same order", async ({ page }) => {
  await english(page);
  const sent: [string, { client_key: string; confirmed_how: string; lines: unknown }][] = [];
  await open(page, "sr", "/sr/new-order", sr(), sent);
  await expect(page.getByTestId("found-shop")).toHaveCount(2);
  await page.getByTestId("shop-search").fill("০১৭১১");
  await expect(page.getByTestId("found-shop")).toHaveCount(1);
  await page.getByTestId("found-shop").click();
  await page.getByTestId("qty-more").first().click();
  await page.getByTestId("qty").first().fill("3");
  await page.getByTestId("review-order").click();
  await expect(page.getByTestId("review-total")).toContainText("300");
  await expect(page.getByTestId("limit-over")).toContainText("100"); // 500 owed + 300 is over 700
  await fits(page);
  let fail = true;
  await page.route("**/api/field/sr/shops/7/orders", (r) => { if (!fail) return r.fallback(); fail = false; sent.push(["", r.request().postDataJSON()]); return r.fulfill({ status: 422, json: { detail: "Not now" } }); });
  await page.getByTestId("send-phone").click();
  await expect(page.getByText("Not now")).toBeVisible();
  await page.getByTestId("review-order").click();
  await page.getByTestId("send-phone").click();
  await expect(page.getByTestId("order-done")).toContainText("261220-5");
  expect(sent[1][0]).toBe("/field/sr/shops/7/orders");
  expect(sent[1][1]).toEqual({ client_key: sent[0][1].client_key, confirmed_how: "phone", lines: [{ product_id: 1, qty: 3 }] });
});

test("an order for a shop without internet waits on the phone", async ({ page }) => {
  await english(page);
  await open(page, "sr", "/sr/new-order?shop=7", sr());
  await page.getByTestId("qty-more").first().click();
  await page.getByTestId("review-order").click();
  await page.route("**/api/**", (r) => r.abort("internetdisconnected"));
  await page.getByTestId("send-verbal").click();
  await expect(page.getByTestId("order-done")).toHaveText(en.offSaved);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("ss_outbox") ?? "[]"))).toMatchObject([{ path: "/field/sr/shops/7/orders", shop: 7, json: { confirmed_how: "verbal" } }]);
});

test("past days: a week at a time, and what was done on one day", async ({ page }) => {
  await english(page);
  const detail = (day: string) => ({ day, visits: [{ id: 1, shop_id: 7, shop: "Rahim Store", at: `${day}T04:00:00Z`, left_at: null, productive: true, outcome: null }, { id: 2, shop_id: 8, shop: "Karim Store", at: `${day}T05:00:00Z`, left_at: null, productive: false, outcome: "no_need" }],
    orders: [{ id: 3, order_no: "1", shop_id: 7, shop: "Rahim Store", status: "placed", visited: true, total: 300, items: [{ name: "Soap", qty: 3 }] }, { id: 4, order_no: "2", shop_id: 9, shop: "Mina Store", status: "requested", visited: false, total: 50, items: [{ name: "Tea", qty: 1 }] }], missed: [{ id: 10, name: "Late Store", reason: "rain" }] });
  await open(page, "sr", "/sr/history", sr(Object.fromEntries(DAYS.map((d) => [`/field/sr/history/${d.day}`, detail(d.day)]))));
  await expect(page.getByTestId("chart-bar")).toHaveCount(7);
  await expect(page.getByTestId("week-after")).toBeDisabled();
  await expect(page.getByTestId("day-visit")).toHaveText([/Rahim Store.*10:00 AM.*Soap × 3/, /Karim Store.*Has enough stock/]);
  await expect(page.getByTestId("day-order")).toHaveCount(2);
  await expect(page.getByTestId("day-missed")).toContainText("Late Store");
  await page.getByTestId("graph-what").getByText(en.pwSales).click();
  await page.getByTestId("chart-bar").nth(5).click();
  await expect(page.getByTestId("chart-now")).toContainText("26,000");
  await page.getByTestId("week-before").click();
  await expect(page.getByTestId("chart-now")).toContainText("20,000"); // the newest day of the week before
  await fits(page);
});

test("the dealer has every function as a box, with what waits on it", async ({ page }) => {
  await english(page);
  await open(page, "dealer", "/dealer", { "/trade/dealer/today": { day: "2026-12-20", orders: { waiting: 4, late: 0, today: 2 }, salesmen: [], problems: [], money: { owed: 0, due: 0, due_shops: 0 }, stock: { tracked: false, low: [] }, returns: 1, closings: 2, new_shops: 0, messages: 3, morning: 0, receipts: 0, plan_saved: true,
    asks: [], doubtful: 0, sales: { today: 5000, week_ago: 4000, days: [1, 2, 3, 4, 5, 6, 7, 0, 1000, 2000, 1500, 3000, 4000, 5000] } }, "/trade/dealers/1": { id: 1, name: "Rahman Traders" } });
  await expect(page.getByTestId("tile")).toHaveCount(8);
  await expect(page.getByTestId("tile").first()).toHaveText(`4${en.orders}`);
  await page.getByTestId("tiles-more").click();
  await expect(page.getByTestId("tile")).toHaveCount(19); // emergencies and doubtful visits are inside the live route
  await expect(page.getByTestId("chart-bar")).toHaveCount(7);
  await expect(page.getByTestId("chart-now")).toContainText("Sunday, 20 December");
  await fits(page);
});

test("the shop owner sees boxes, what is owed and the last orders", async ({ page }) => {
  await english(page);
  const old = (id: number, day: string, total: number, status = "delivered") => ({ id, order_no: `n-${id}`, order_day: day, delivery_day: day, status, dealer: "D", dealer_phone: null, own: true, total, source_tag: "real", lines: [{ product_id: 1, name: "Soap", qty: 1, unit_price: total, delivered_qty: 1 }], events: [] });
  await open(page, "shop", "/shop", { "/shops/me": { shop_name: "Rahim Store", can_order: true, status: "approved", photos: [], timeline: [] }, "/shops/me/orders": [old(9, "2026-12-20", 900, "placed"), old(8, "2026-12-12", 700), old(7, "2026-12-02", 100, "cancelled")], "/shops/me/account": { owed: 1500, promised_day: null, unknown: 0, entries: [] }, "/shops/me/products": GOODS });
  await expect(page.getByTestId("owed")).toContainText("1,500");
  await expect(page.getByTestId("tile")).toHaveCount(5);
  await expect(page.getByTestId("chart-bar")).toHaveCount(2); // a cancelled order bought nothing
  await expect(page.getByTestId("coming")).toBeVisible();
  await fits(page);
  await page.getByTestId("tile").first().click();
  await expect(page).toHaveURL(/\/shop\/goods$/);
  await expect(page.getByTestId("product-row")).toHaveCount(2);
});
