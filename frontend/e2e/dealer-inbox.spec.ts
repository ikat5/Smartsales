import { expect, test, type Page } from "@playwright/test";

// Dealer order inbox and print (B4). The API is faked in the browser, so this needs no login and no database.
const line = (product: string, qty: number, unit_price: number) => ({ product, qty, unit_price, total: qty * unit_price });
const order = (id: number, shop: string, market: string, route: string) => ({
  id, order_no: `270301-${id}`, status: "placed", delivery_day: "2027-03-02", shop, owner_name: "Rahim", phone: "+8801712345678",
  market, route, lines: [line("Biscuit", 10, 10.5), line("Chips", 4, 25)], total: 205,
});
const INBOX = {
  day: "2027-03-02", count: 3, total: 615,
  markets: [
    { id: 1, name: "Amber", routes: [{ id: 9, name: "R9", orders: [order(2, "Karim Store", "Amber", "R9")] }] },
    { id: 2, name: "Colony", routes: [{ id: 10, name: "R1", orders: [order(1, "Rahim Store", "Colony", "R1"), order(3, "Jamal Store", "Colony", "R1")] }] },
  ],
};

const dealerOrder = (id: number, shop: string) => ({
  id, order_no: `270301-${id}`, order_day: "2027-03-01", delivery_day: "2027-03-02", status: "placed", dealer_id: 1, salesman_id: 1, salesman_name: null,
  shop_id: id, shop_name: shop, shop_owner: "Rahim", shop_phone: "+8801712345678", route_id: 1, route_name: "R1", market_name: "Colony",
  ordered_qty: 14, delivered_qty: 0, ordered_total_value: 205, delivered_total_value: 0, collected_amount: null, delivery: null,
  lines: [{ product_id: 1, product_name: "Biscuit", sku: "B", qty: 10, unit_price: 10.5, delivered_qty: null }], returns: [], source_tag: "simulated",
});
const ORDERS = { orders: [dealerOrder(1, "Rahim Store"), dealerOrder(2, "Karim Store"), dealerOrder(3, "Jamal Store")], return_reasons: [] };

async function openInbox(page: Page, asked: string[] = []) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith("/trade/inbox")) {
      asked.push(url.search);
      return r.fulfill({ json: url.search ? { ...INBOX, markets: [], count: 0, total: 0, day: url.searchParams.get("day") } : INBOX });
    }
    if (url.pathname.endsWith("/trade/dealer/board")) return r.fulfill({ json: { tracked: false, cover_days: 14, products: [] } });
    if (url.pathname.endsWith("/trade/dealer/orders")) return r.fulfill({ json: ORDERS });
    if (url.pathname.endsWith("/trade/dealers/1")) return r.fulfill({ json: { id: 1, code: "D1", name: "Rahman", area: null, phone: null, address: null, markets: [], logins: [], source_tag: "real" } });
    return r.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "dealer", company_id: "c", company_slug: "c", dealer_id: 1 }));
  });
  await page.goto("/dealer/orders");
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByTestId("orders-all").click(); // phones open the short list first
}

test("dealer sees each order once, as a card with a status word, in Bangla, at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openInbox(page);
  await expect(page.getByTestId("order")).toHaveCount(3);
  await expect(page.getByTestId("order").first()).toContainText("Rahim Store");
  await expect(page.getByTestId("order-status-1")).toHaveText("অর্ডার হয়েছে");
  await expect(page.getByTestId("print-order").first()).toBeHidden(); // the sheets are for paper only
  await expect(page.getByTestId("day")).toHaveValue("2027-03-02");
  await expect(page.getByTestId("day-words")).toHaveText("মঙ্গল ২ মার্চ"); // the date box shows the browser's format, so the day is also written out
  const tabs = page.getByRole("navigation", { name: "প্রধান মেনু" });
  await expect(page.getByTestId("dealer-bar")).toBeVisible();
  await expect(tabs).toBeVisible();
  await expect(tabs).toContainText("অর্ডার");
  await expect(tabs).toContainText("টাকা");
  await expect(tabs).toContainText("মজুত");
  // sticky print bar sits cleanly above the shared bottom tab bar without overlap
  const [barBox, tabBox] = await Promise.all([page.getByTestId("dealer-bar").boundingBox(), tabs.boundingBox()]);
  expect(barBox && tabBox && barBox.y + barBox.height <= tabBox.y + 1).toBe(true);
  // the drawer of an accepted order: a new day or a cancellation; the salesman writes the delivery
  await page.getByTestId("order").first().click();
  await page.getByText("ডেলিভারির দিন বদলান").click();
  await expect(page.getByTestId("move-day")).toBeVisible();
  await expect(page.getByTestId("delivery-form-1")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("move-day")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(2400); // was about 4,700 px with every order twice
});

test("print gives one order per page with visible header and no menu; a day without orders says so", async ({ page }) => {
  const asked: string[] = [];
  await openInbox(page, asked);
  await expect(page.getByTestId("order")).toHaveCount(3);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("print-order")).toHaveCount(3);
  await expect(page.getByTestId("print-header").first()).toBeVisible();
  await expect(page.getByTestId("print-header").first()).toContainText("Rahman");
  await expect(page.getByTestId("print-header").first()).toContainText("270301-2");
  await expect(page.getByTestId("order").first()).toBeHidden(); // the cards stay off the paper
  await expect(page.getByTestId("dealer-bar")).toBeHidden();
  await expect(page.getByRole("navigation", { name: "প্রধান মেনু" })).toBeHidden();
  await expect(page.getByTestId("print-summary")).toContainText("৳615");
  const small = await page.getByTestId("print-sheet").locator("*").evaluateAll((els) => els.filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((px) => px < 14.6));
  expect(small).toEqual([]); // 11 pt is 14.67 px
  await expect(page.getByTestId("print-order").first()).toBeVisible();
  await expect(page.locator("header").first()).toBeHidden();
  const pages = await page.getByTestId("print-sheet").locator("> div").evaluateAll((els) => els.map((e) => getComputedStyle(e).breakBefore));
  expect(pages).toEqual(["auto", "page", "page"]);
  await page.emulateMedia({ media: "screen" });
  await page.getByTestId("language").getByText("EN").click();
  await expect(page.getByTestId("day-words")).toHaveText("Tue 2 Mar");
  await page.getByTestId("day").fill("2027-03-09");
  await expect(page.getByTestId("summary-line")).toContainText("0 orders");
  await expect(page.getByTestId("dealer-bar")).toBeHidden(); // nothing to print on an empty day
  expect(asked.at(-1)).toBe("?day=2027-03-09");
});

test("dealer map shows route legend in words at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith("/trade/dealer/map")) {
      return r.fulfill({
        json: {
          dealer: { id: 1, code: "D1", name: "Rahman", area: "Amberkhana", source_tag: "real" },
          summary: { markets: 1, routes: 1, shops: 1, total_distance_km: 1.5 },
          markets: [{ id: 1, name: "Amber", lat: 24.9, lon: 91.87 }],
          routes: [{
            id: 9, name: "R9", market_id: 1, market_name: "Amber", color: "#1d4ed8",
            distance_km: 1.5, line_kind: "road",
            geometry: [[91.87, 24.9], [91.88, 24.91]],
            stops: [{ shop_id: 1, seq: 1, name: "Karim Store", owner_name: "Karim", phone: "01711000001", lat: 24.9, lon: 91.87 }],
          }],
        },
      });
    }
    return r.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "dealer", company_id: "c", company_slug: "c", dealer_id: 1 }));
  });
  await page.goto("/dealer/map");
  await expect(page.getByTestId("dealer-map-legend")).toBeVisible();
  await expect(page.getByTestId("dealer-map-legend")).toContainText("R9");
  await expect(page.getByTestId("dealer-map-legend")).toContainText("সড়ক পথ");
  await expect(page.getByTestId("route-badge-9")).toHaveText("সড়ক পথ");
  await expect(page.getByTestId("back")).toBeVisible(); // a page inside a task has the way back instead of the menu
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
