import { expect, test, type Page } from "@playwright/test";

// C4: the live map page with a faked API (no login, no database): list, search by mobile, one salesman's day, at 360 px.
const SR = { salesman_id: 7, name: "Hasan", phone: "01711000001", market: "Colony Bazar", assigned: true, checked_in: true, outside_fence: true,
  last_ping_at: new Date().toISOString(), lon: 91.87, lat: 24.9, accuracy: 10, source_tag: "simulated" };
const DAY = { day: "2026-12-20", sr: { id: 7, name: "Hasan", phone: "01711000001" }, market: "Colony Bazar",
  fence: { type: "Polygon", coordinates: [[[91.86, 24.89], [91.89, 24.89], [91.89, 24.91], [91.86, 24.91], [91.86, 24.89]]] }, areas: [{ name: "Ward 1", planned: 2, visited: 1 }, { name: "Ward 2", planned: 1, visited: 0 }],
  path: [{ ts: "2026-12-20T04:00:00Z", lon: 91.87, lat: 24.9, accuracy: 10, source_tag: "simulated" }, { ts: "2026-12-20T04:05:00Z", lon: 91.88, lat: 24.9, accuracy: 10, source_tag: "simulated" }],
  visits: [{ shop_id: 1, name: "Shop 1", ts: "2026-12-20T04:10:00Z", lon: 91.87, lat: 24.9, outside: false }, { shop_id: 9, name: "Stray shop", ts: "2026-12-20T05:00:00Z", lon: 91.9, lat: 24.9, outside: true }],
  adherence: { share: 0.5, in_order: true, planned: 2, visited: 1, outside: 1, missed: [{ shop_id: 2, name: "Shop 2", lon: 91.88, lat: 24.9 }] } };

async function open(page: Page) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const p = url.pathname.replace("/api", "");
    const q = url.searchParams.get("q");
    const json = p === "/field/live" ? { day: DAY.day, demo: false, srs: q && q !== "01711000001" ? [] : [SR] } : p === "/field/live/7" ? DAY
      : p === "/company" ? { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} } : p === "/alerts" ? { unread: 0, items: [] } : [];
    return r.fulfill({ json });
  });
  await page.addInitScript((me) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify(me));
  }, { user_id: "u", email: "cu@test.local", role: "company_user", company_id: "c", company_slug: "c" });
  await page.goto("/company/field/live");
}

test("live page: list, search by mobile, one salesman's day, no overflow at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await expect(page.getByTestId("live-list")).toContainText("Hasan");
  await expect(page.getByTestId("live-list")).not.toContainText("Outside the market"); // the dealer watches that
  await page.getByTestId("live-search").fill("01711000001");
  await page.getByTestId("live-search-go").click();
  await expect(page.getByTestId("live-list")).toContainText("01711000001");
  await expect(page.getByText("Not visited yet: Shop 2")).toBeVisible();
  await expect(page.getByText("Outside the assigned market")).toBeVisible();
  await expect(page.getByTestId("areas")).toHaveText("Area covered: Ward 1 (1 of 2 shops)");
  await expect(page.getByText(/demo/i)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByTestId("live-search").fill("01799999999");
  await page.getByTestId("live-search-go").click();
  await expect(page.getByText("No salesman has this mobile number")).toBeVisible();
});
