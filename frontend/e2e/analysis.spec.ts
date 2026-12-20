import { expect, test, type Page } from "@playwright/test";
import { DISTRIBUTION, FORECAST, HOTSPOTS, INVENTORY_RISK, INVENTORY_SUMMARY, ROUTES, TARGETS } from "./fixtures/analysis-mock";

// Analysis pages with a faked API. The loaded state uses MOCK data (the demo company has none); the empty state is the real "not analysed yet" answer (404).
const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };

async function open(page: Page, path: string, answers: Record<string, unknown> = {}) {
  await page.unroute("**/api/**");
  await page.route("**/api/**", (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api", "");
    const hit = Object.keys(answers).find((k) => p.startsWith(k));
    if (hit && answers[hit] === 404) return r.fulfill({ status: 404, json: { detail: "No results yet" } });
    return r.fulfill({ json: hit ? answers[hit] : p === "/company" ? COMPANY : p === "/alerts" ? { unread: 0, items: [] } : [] });
  });
  await page.addInitScript((me) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify(me));
  }, { user_id: "u", email: "management@test.local", role: "company_user", company_id: "c", company_slug: "c" });
  await page.goto(path);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const width of [360, 1280]) {
  test(`forecast with mock data: sentence, key in words, text alternative at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "/company/forecast", { "/engines/forecast/metrics": { metrics: {} }, "/engines/forecast": FORECAST });
    await expect(page.getByTestId("chart-answer").first()).toContainText(/^About [\d,]+ units in the week of .*, most likely between [\d,]+ and [\d,]+\.$/);
    const key = page.getByRole("list", { name: "Chart key" });
    await expect(key).toContainText("Actual sales");
    await expect(key).toContainText("Likely range");
    await expect(page.getByTestId("forecast-chart")).toHaveAttribute("aria-label", /Line chart/);
    await page.getByText("See these numbers in a table").click();
    await expect(page.getByRole("table").first()).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });

  test(`distribution with mock data: cost sentence, map legend and no overflow at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "/company/distribution", { "/engines/distribution": DISTRIBUTION });
    await expect(page.getByTestId("chart-answer")).toHaveText("The cost per unit falls from ৳41.5 at 300 units a day to ৳22.25 at 35,000 units a day.");
    await expect(page.getByTestId("map-legend")).toContainText("Warehouse");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test("hotspots, targets, routes, inventory with mock data at 360 px: legends, status pills and no overflow", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });

  await open(page, "/company/hotspots", { "/engines/products": [{ id: 1, name: "Soap 100g" }], "/engines/hotspots": HOTSPOTS });
  await expect(page.getByTestId("map-legend")).toContainText("Top hotspot");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await open(page, "/company/targets", { "/engines/targets": TARGETS, "/geo/units": { features: [] } });
  await expect(page.getByTestId("map-legend")).toContainText("Territory A-01");
  await expect(page.getByTestId("workload")).toContainText("Over 100%");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await open(page, "/company/routes", { "/engines/routes": ROUTES, "/company/sales-history": { next_week: "2026-06-22" } });
  await expect(page.getByTestId("map-legend")).toContainText("Problem:");
  await expect(page.getByTestId("map-legend")).toContainText("Visit dropped today");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await open(page, "/company/inventory", { "/engines/inventory/stockout-risk": INVENTORY_RISK, "/engines/inventory": INVENTORY_SUMMARY });
  await expect(page.getByTestId("inv-risk")).toContainText("Out of stock");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

for (const path of ["forecast", "hotspots", "distribution", "targets", "routes", "inventory"]) {
  test(`${path}: not analysed yet shows its next step at 360 px`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    await open(page, `/company/${path}`, { "/engines/products": [], "/engines": 404 });
    await expect(page.getByTestId("empty")).toBeVisible();
    await expect(page.getByRole("link", { name: "Upload data" })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}
