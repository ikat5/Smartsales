import { expect, test, type Page, type Route } from "@playwright/test";
import { en } from "../src/lib/i18n";

// The salesman's work without internet, with the real service worker. The API is faked in the browser.
test.use({ serviceWorkers: "allow", permissions: ["geolocation"], geolocation: { latitude: 24.8949, longitude: 91.8687 } });
const PLAN = { day: "x", market: { id: 1, name: "Colony Bazar" }, routes: [{ id: 1, name: "R1", shops: [
  { id: 7, name: "Rahim Store", owner_name: null, seq: 1, visit_id: null, status: null, reasons: [], owed: 500, promised_day: null, phone: null,
    orders: [{ id: 31, order_no: "270303-31", status: "placed", rest_open: false, channel: "shop_app", delivery_day: "2027-03-03", total: 100 }] },
  { id: 8, name: "Karim Store", owner_name: null, seq: 2, visit_id: null, status: null, reasons: [], owed: 0, promised_day: null, phone: null, orders: [] }] }] };
const ORDER = { id: 31, order_no: "270303-31", shop: "Rahim Store", status: "placed", rest_open: false, return_reasons: [], lines: [{ product_id: 1, sku: "B", product_name: "Biscuit", qty: 10, left: 10, unit_price: 10, delivered_qty: null }] };
type Sent = { path: string; body: Record<string, unknown>; ago: number };

async function open(page: Page, sent: Sent[], refuse = "") {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route("**/api/**", (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api", "");
    if (r.request().method() === "POST") {
      if (refuse && p.includes(refuse)) return r.fulfill({ status: 422, json: { detail: "The shop owes only 5" } });
      if (p !== "/field/sr/phone") sent.push({ path: p, body: r.request().postDataJSON(), ago: Number(r.request().headers()["x-ago-seconds"]) });
      return r.fulfill({ json: { saved: "now", owed: 0 } });
    }
    return r.fulfill({ json: ({ "/field/sr/routes": PLAN, "/field/sr/products": [{ id: 1, name: "Biscuit", price: 10, case_size: 12 }], "/field/sr/orders/31": ORDER,
      "/field/sr/today": { name: "Kamal", market: "Colony Bazar", attendance: null }, "/field/sr/route-map": { demo: false, market: { name: "Colony Bazar", fence: null }, shops: [], path: [] },
      "/field/sr/closing": { cash: 0, other: {}, stock: [], last: null }, "/shops/tasks": { checklist: [], shop_types: [], tasks: [] } } as Record<string, unknown>)[p] ?? [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_lang", "en");
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "sr", company_id: "c", company_slug: "c", salesman_id: 1 }));
    Object.defineProperty(navigator, "permissions", { value: { query: async () => ({ state: "granted", addEventListener() {}, removeEventListener() {} }) } });
  });
  await page.goto("/sr/shops");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect(page.getByTestId("shop-row")).toHaveCount(2);
  await page.goto("/sr/shops/order?visit=1&shop=8"); // the products are read once with internet
  await expect(page.getByTestId("product-row")).toHaveCount(1);
  await page.goto("/sr/shops");
  await expect(page.getByTestId("shop-row")).toHaveCount(2);
}
test("order, delivery and payment without internet: a restart of the page keeps them, and they are sent in order", async ({ page, context }) => {
  const sent: Sent[] = [];
  await open(page, sent);
  await context.setOffline(true);
  await page.route("**/api/**", (r) => r.abort("internetdisconnected"));
  await page.reload(); // the page itself comes from the phone
  await expect(page.getByTestId("shop-row")).toHaveCount(2);
  await expect(page.getByTestId("outbox")).toContainText(en.offNow);
  await page.getByTestId("open-shop").nth(1).click();
  await page.getByTestId("start-visit").click();
  await page.getByTestId("qty-more").click();
  await page.getByTestId("qty").fill("3");
  await page.getByTestId("submit-order").click();
  await page.getByTestId("confirm-order").click();
  await expect(page.getByText(en.offSaved)).toBeVisible();
  await page.goto("/sr/deliver?order=31");
  await page.getByTestId("collected-amount-31").fill("100");
  await page.getByTestId("submit-delivery-31").click();
  await page.waitForURL("**/sr/shops");
  await page.getByTestId("open-shop").first().click();
  await page.getByTestId("pay-open").click();
  for (const k of ["2", "00"]) await page.getByRole("button", { name: k, exact: true }).click();
  await page.getByTestId("pay-save").click();
  await page.waitForURL("**/sr/shops/visit?shop=7"); // the app goes back to the shop by itself, from the phone
  await expect(page.getByTestId("outbox")).toContainText("3 saved on this phone");
  await page.goto("/sr/shops");
  await expect(page.getByTestId("shop-waiting")).toHaveCount(2);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/offline.png` });
  await page.unroute("**/api/**");
  const back: Sent[] = [];
  await page.route("**/api/**", (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: PLAN });
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    if (path !== "/field/sr/phone") back.push({ path, body: r.request().postDataJSON(), ago: Number(r.request().headers()["x-ago-seconds"]) });
    return r.fulfill({ json: {} });
  });
  await context.setOffline(false);
  await expect(page.getByTestId("outbox")).toBeHidden();
  expect(sent).toEqual([]);
  expect(back.map((s) => s.path)).toEqual(["/field/sr/offline-visit", "/field/sr/orders/31/deliver", "/field/sr/shops/7/payment"]);
  expect(back[0].body).toMatchObject({ shop_id: 8, visit_id: null, lon: 91.8687, lat: 24.8949, confirmed_how: "verbal", lines: [{ product_id: 1, qty: 3, refused: false }], client_key: expect.any(String) });
  expect(back.every((s) => s.ago >= 0 && s.ago < 60)).toBe(true);
});

test("what the server refuses stays on the phone with its reason until the salesman removes it", async ({ page, context }) => {
  const sent: Sent[] = [];
  await open(page, sent, "/payment");
  await context.setOffline(true);
  const cut = (r: Route) => r.abort("internetdisconnected"); // the faked API would answer without internet too
  await page.route("**/payment", cut);
  await page.getByTestId("open-shop").first().click();
  await page.getByTestId("pay-open").click();
  for (const k of ["2", "00"]) await page.getByRole("button", { name: k, exact: true }).click();
  await page.getByTestId("pay-save").click();
  await expect(page.getByTestId("outbox")).toContainText("1 saved on this phone");
  await page.unroute("**/payment", cut);
  await context.setOffline(false);
  await expect(page.getByTestId("refused")).toContainText("The shop owes only 5");
  await page.getByTestId("refused-ask").click();
  await expect(page.getByTestId("refused")).toHaveCount(1); // asked once more first
  await page.getByTestId("refused-remove").click();
  await expect(page.getByTestId("refused")).toHaveCount(0);
});

test("saved work comes back when the browser lost its quick copy (a dead battery)", async ({ page, context }) => {
  await open(page, []);
  await context.setOffline(true);
  await page.route("**/api/**", (r) => r.abort("internetdisconnected"));
  await page.goto("/sr/deliver?order=31");
  await page.getByTestId("collected-amount-31").fill("100");
  await page.getByTestId("submit-delivery-31").click();
  await expect(page.getByTestId("sync-state")).toContainText("1 saved on this phone");
  await page.waitForURL("**/sr/shops");
  await expect(page.getByTestId("shop-row").first()).toBeVisible();
  await page.evaluate(() => localStorage.removeItem("ss_outbox"));
  await page.goto("/sr/shops");
  await expect(page.getByTestId("sync-state")).toContainText("1 saved on this phone");
});
