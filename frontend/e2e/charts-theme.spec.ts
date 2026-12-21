import { expect, test, type Page } from "@playwright/test";
import { DISTRIBUTION, FORECAST } from "./fixtures/analysis-mock";

// SG-5: charts follow the theme. Faked API, no backend. Screenshots land in test-results/shots/charts/.
const WASTAGE = {
  date_from: "2026-12-18", date_to: "2026-12-19", q: "", trend: "rising", threshold_pct: 15, threshold_tag: "real", high_wastage_days: 1, data_error_days: 0,
  total_input_kg: 300, total_output_kg: 250, total_wastage_kg: 50, avg_wastage_pct: 20, source_tag: "real",
  rows: [
    { day: "2026-12-18", input_kg: 200, output_kg: 180, wastage_kg: 20, wastage_pct: 10, high_wastage: false, data_error: false, manpower: null, note: null, source_tag: "real" },
    { day: "2026-12-19", input_kg: 100, output_kg: 70, wastage_kg: 30, wastage_pct: 30, high_wastage: true, data_error: false, manpower: null, note: null, source_tag: "real" },
  ],
};
const CONSUMPTION = { date_from: "2026-12-18", date_to: "2026-12-19", q: "", rows: [], by_material: [], daily_totals: [], total_kg: 0, materials_count: 0, days_count: 0, source_tag: "real" };
const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };
const ANSWERS: Record<string, unknown> = {
  "/engines/forecast/metrics": { metrics: {} }, "/engines/forecast": FORECAST, "/engines/distribution": DISTRIBUTION,
  "/factory/production/wastage": WASTAGE, "/factory/production/consumption": CONSUMPTION,
};

async function open(page: Page, path: string, theme: "dark" | "light") {
  await page.route("**/api/**", (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api", "");
    const hit = Object.keys(ANSWERS).sort((a, b) => b.length - a.length).find((k) => p.startsWith(k));
    return r.fulfill({ json: hit ? ANSWERS[hit] : p === "/company" ? COMPANY : p === "/alerts" ? { unread: 0, items: [] } : [] });
  });
  await page.addInitScript((t) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: "m@test.local", role: "company_user", company_id: "c", company_slug: "c" }));
    localStorage.setItem("salesgate-theme", t);
  }, theme);
  await page.goto(path);
}

for (const [slug, path, id] of [["forecast", "/company/forecast", "forecast-chart"], ["factory", "/company/factory", "wastage-chart"], ["distribution", "/company/distribution", "cost-chart"]] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`${slug} chart in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page, path, theme);
      const chart = page.locator(`[data-testid="${id}"], [role="img"]`).first();
      await expect(chart).toBeVisible();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `test-results/shots/charts/${slug}-${theme}.png`, fullPage: true });
    });
  }
}

test("switching theme re-colours the factory chart without a reload", async ({ page }) => {
  await open(page, "/company/factory", "dark");
  const line = page.getByTestId("wastage-chart").locator("path.recharts-curve").first();
  await expect(line).toHaveAttribute("stroke", "#F6F8FB");
  await page.evaluate(() => { localStorage.setItem("salesgate-theme", "light"); document.documentElement.classList.remove("dark"); window.dispatchEvent(new Event("salesgate-theme")); });
  await expect(line).toHaveAttribute("stroke", "#0C193B");
});
