import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/lib/i18n";
import { openAs } from "./fake-api";

// No visit before Start work, orders of the other side appear by themselves, and the company removes people. The API is faked in the browser.
test.use({ viewport: { width: 360, height: 780 }, permissions: ["geolocation"], geolocation: { latitude: 24.9, longitude: 91.87 } });
const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" });
const english = (page: Page) => page.addInitScript(() => localStorage.setItem("ss_lang", "en"));
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
const AT = { status: "on_time", checked_in_at: `${day}T03:00:00Z`, distance_m: 5 };
const order = (id: number, more: object = {}) => ({ id, order_no: `N-${id}`, status: "placed", rest_open: false, channel: "shop_app", delivery_day: day, total: 100, items: [], ...more });
const plan = { market: { id: 1, name: "Colony" }, routes: [{ id: 1, name: "R", shops: [{ id: 7, name: "Shop 7", owner_name: null, phone: null, seq: 1, visit_id: null, status: null, lon: 91.87, lat: 24.9, owed: 50, orders: [order(1)] }] }] };

test("the visit page asks for Start work, opens after it, and stays open without internet", async ({ page, context }) => {
  await english(page);
  let work: object = { attendance: null, ended_at: null };
  const visits: string[] = [];
  await openAs(page, "sr", "/sr/shops/visit?shop=7", (u) => {
    const p = u.pathname.replace("/api/field/sr/", "");
    if (p === "today") return { name: "Karim", market: "Colony", ...work };
    if (p === "route-map") return { demo: false, market: null, shops: [], path: [] };
    if (p === "visits") { visits.push(p); return { id: 5 }; }
    return p === "routes" ? plan : undefined;
  });
  await expect(page.getByTestId("start-first")).toHaveText(en.startFirst);
  await expect(page.getByTestId("start-visit")).toHaveCount(0);
  await expect(page.getByText(en.deliverNow, { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("go-start")).toHaveAttribute("href", "/sr/shops");
  await fits(page);
  await context.setOffline(true); // the start may have been impossible: the visit is taken and the dealer looks at it
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByTestId("start-visit")).toBeVisible();
  await context.setOffline(false);
  work = { attendance: AT, ended_at: null };
  await page.reload();
  await expect(page.getByText(en.deliverNow, { exact: true })).toBeVisible();
  await page.getByTestId("start-visit").click();
  await expect.poll(() => visits.length).toBe(1);
  work = { attendance: AT, ended_at: `${day}T09:00:00Z` };
  await page.goto("/sr/shops/visit?shop=7");
  await expect(page.getByTestId("start-first")).toHaveText(en.startFirstAgain);
});

const dayOrder = (x: object) => ({ shop: "Shop 7", market: "Colony", mine: false, order_day: "2026-12-01", lines: [{ product_id: 1, name: "Soap", qty: 2, unit_price: 50, delivered_qty: null, pending_qty: 2 }], delivered_total: 0, pending_qty: 2, pending_total_value: 100, cancelled_qty: 0, cancelled_total_value: 0, ...x });
test("a new order of a shop appears at the salesman by itself, also from a shop that is not on the list", async ({ page }) => {
  await english(page);
  let more: object[] = [];
  await openAs(page, "sr", "/sr/orders", (u) => {
    if (u.pathname.endsWith("/sr/routes")) return plan;
    return u.pathname.endsWith("/sr/day-orders") ? [dayOrder({ ...order(1), shop_id: 7 }), ...more] : undefined;
  });
  await expect(page.getByTestId("sr-order")).toHaveCount(1);
  more = [dayOrder({ ...order(2, { status: "requested" }), shop_id: 9, shop: "Shop 9", market: "Other" })];
  const other = page.getByTestId("sr-order").nth(1); // the shops of today's route come first
  await expect(other).toContainText("Shop 9", { timeout: 12_000 }); // nobody touches the page
  await expect(other).toContainText(en.orderFromApp);
  await expect(page.locator('a[data-testid="sr-order"]')).toHaveCount(1); // only a shop on today's list can be opened
  await fits(page);
});

test("an order the salesman wrote appears in the shop's portal by itself", async ({ page }) => {
  await english(page);
  const row = { ...order(3), order_day: day, own: false, dealer: "D1", dealer_phone: null, events: [], lines: [{ product_id: 1, name: "Soap", qty: 2, unit_price: 50, delivered_qty: null }], status: "requested" };
  let rows: object[] = [];
  await openAs(page, "shop", "/shop/orders", (u) => (u.pathname.endsWith("/shops/me/orders") ? rows : undefined));
  await expect(page.getByText(en.ordersEmpty)).toBeVisible();
  rows = [row];
  await expect(page.getByTestId("shop-order")).toContainText(en.bySalesman, { timeout: 12_000 });
});

for (const [kind, path, list] of [["dealer", "/company/trade/dealers", "/trade/dealers"], ["salesman", "/company/field/salesmen", "/field/salesmen"], ["shop", "/company/trade/shops", "/trade/people/shops"]] as const) {
  test(`the company removes a ${kind} after it read what that changes`, async ({ page }) => {
    let gone = false;
    const row = { id: 4, kind: "shop", code: "D", ext_id: "S", name: "Rafik", owner_name: null, area: null, address: null, phone: null, market: null, dealer: null, dealer_id: null, login: "rafik@test.local", logins: [], markets: [], has_login: true, active: true, lon: null, lat: null, source_tag: "real" };
    await openAs(page, "company_user", path, (u, r) => {
      const p = u.pathname.replace("/api", "");
      if (p === `/trade/people/${kind}/4`) {
        if (r.request().method() === "DELETE") gone = true;
        return { name: "Rafik", effects: ["The login stops working at once."] };
      }
      return p === list ? (gone ? [] : [row]) : undefined;
    });
    await expect(page.getByTestId(`remove-${kind}-4`)).toBeVisible();
    await fits(page);
    await page.getByTestId(`remove-${kind}-4`).click();
    const box = page.getByTestId("remove-dialog");
    await expect(box).toContainText("Remove Rafik?");
    await expect(box.getByTestId("consequences")).toContainText("The login stops working at once.");
    await box.getByRole("button", { name: "Cancel" }).click();
    expect(gone).toBe(false);
    await page.getByTestId(`remove-${kind}-4`).click();
    await page.getByTestId("confirm-action").click();
    await expect(page.getByTestId(`remove-${kind}-4`)).toHaveCount(0);
    expect(gone).toBe(true);
    await fits(page);
  });
}
