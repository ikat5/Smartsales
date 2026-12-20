import { expect, test, type Page } from "@playwright/test";

// SR order flow (C3). The API is faked in the browser, so this needs no login and no database.
const PRODUCTS = [{ id: 1, name: "Biscuit", price: 10.5, case_size: 12 }, { id: 2, name: "Chips", price: 25, case_size: 24 }, { id: 3, name: "Juice", price: 8, case_size: 24 }];
const PLAN = { day: "2026-12-20", market: { id: 1, name: "Colony Bazar" }, routes: [{ id: 1, name: "R1", shops: [{ id: 7, name: "Rahim Store", owner_name: "Rahim", seq: 1, visit_id: null, status: null }] }] };

async function openAs(page: Page, path: string, ended: unknown[] = []) {
  await page.route("**/api/**", async (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api", "");
    if (p === "/field/sr/routes") return r.fulfill({ json: PLAN });
    if (p === "/field/sr/products") return r.fulfill({ json: PRODUCTS });
    if (p === "/field/sr/visits/5/end") {
      ended.push(r.request().postDataJSON());
      return r.fulfill({ json: { visit_id: 5, minutes: 12, failed: 1, failed_today: 1, order: { id: 9, order_no: "261220-9", status: "placed", delivery_day: "2026-12-21", total: 153, lines: 2 } } });
    }
    return r.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "sr", company_id: "c", company_slug: "c", salesman_id: 1 }));
    // the SR page is locked until location is allowed
    Object.defineProperty(navigator, "permissions", { value: { query: async () => ({ state: "granted", addEventListener() {}, removeEventListener() {} }) } });
  });
  await page.goto(path);
}

test("SR lists shops in route order and submits an order with one refused line", async ({ page }) => {
  const ended: unknown[] = [];
  await page.setViewportSize({ width: 360, height: 740 });
  await openAs(page, "/sr/shops", ended);
  await expect(page.getByTestId("shop-row")).toHaveCount(1);
  await page.goto("/sr/shops/order?visit=5&shop=7");
  const rows = page.getByTestId("product-row");
  await rows.nth(0).getByTestId("qty").fill("10");
  await rows.nth(1).getByTestId("qty").fill("4");
  await rows.nth(1).getByTestId("refuse").check();
  await rows.nth(2).getByTestId("qty").fill("6");
  await expect(page.getByTestId("total")).toContainText("153");
  await page.getByTestId("submit-order").click();
  await expect(page.getByText("261220-9")).toBeVisible();
  expect(ended).toEqual([{ lines: [{ product_id: 1, qty: 10, refused: false }, { product_id: 2, qty: 4, refused: true }, { product_id: 3, qty: 6, refused: false }], cancel: false }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("submitting with nothing entered asks for a quantity and sends nothing", async ({ page }) => {
  const ended: unknown[] = [];
  await openAs(page, "/sr/shops/order?visit=5&shop=7", ended);
  await page.getByTestId("submit-order").click();
  await expect(page.getByRole("alert").filter({ hasText: "অর্ডার" })).toBeVisible();
  expect(ended).toEqual([]);
});
