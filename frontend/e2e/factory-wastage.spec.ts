import { expect, test, type Page } from "@playwright/test";

// NumberFlow draws digit wheels, so its textContent is "0123456789"; read the value it announces instead.
// shortcut: reads the element's private _data, switch to toHaveAccessibleName if Playwright learns ElementInternals roles.
const figureText = (page: Page, testId: string) =>
  page.getByTestId(testId).locator("number-flow-react").evaluate((el) => (el as unknown as { _data: { valueAsString: string } })._data.valueAsString);

const CONSUMPTION_REPORT = {
  date_from: "2026-12-18",
  date_to: "2026-12-20",
  q: "",
  rows: [
    { day: "2026-12-18", raw_material_id: 1, code: "RM-001", name: "Palm Oil", unit: "kg", kg: 120, source_tag: "real" },
    { day: "2026-12-18", raw_material_id: 2, code: "RM-002", name: "Caustic Soda", unit: "kg", kg: 80, source_tag: "real" },
    { day: "2026-12-19", raw_material_id: 1, code: "RM-001", name: "Palm Oil", unit: "kg", kg: 60, source_tag: "real" },
    { day: "2026-12-19", raw_material_id: 2, code: "RM-002", name: "Caustic Soda", unit: "kg", kg: 40, source_tag: "real" },
    { day: "2026-12-20", raw_material_id: 1, code: "RM-001", name: "Palm Oil", unit: "kg", kg: 100, source_tag: "real" },
  ],
  by_material: [
    { raw_material_id: 1, code: "RM-001", name: "Palm Oil", unit: "kg", total_kg: 280, days: 3, source_tag: "real" },
    { raw_material_id: 2, code: "RM-002", name: "Caustic Soda", unit: "kg", total_kg: 120, days: 2, source_tag: "real" },
  ],
  daily_totals: [
    { day: "2026-12-18", total_kg: 200, materials_count: 2, source_tag: "real" },
    { day: "2026-12-19", total_kg: 100, materials_count: 2, source_tag: "real" },
    { day: "2026-12-20", total_kg: 100, materials_count: 1, source_tag: "real" },
  ],
  total_kg: 400,
  materials_count: 2,
  days_count: 3,
  source_tag: "real",
};

const WASTAGE_REPORT = {
  date_from: "2026-12-18",
  date_to: "2026-12-20",
  q: "",
  rows: [
    {
      day: "2026-12-18",
      input_kg: 200,
      output_kg: 180,
      wastage_kg: 20,
      wastage_pct: 10,
      high_wastage: false,
      data_error: false,
      manpower: 20,
      note: "Normal shift",
      source_tag: "real",
    },
    {
      day: "2026-12-19",
      input_kg: 100,
      output_kg: 70,
      wastage_kg: 30,
      wastage_pct: 30,
      high_wastage: true,
      data_error: false,
      manpower: 18,
      note: "Batch spill",
      source_tag: "real",
    },
    {
      day: "2026-12-20",
      input_kg: 100,
      output_kg: 120,
      wastage_kg: null,
      wastage_pct: null,
      high_wastage: false,
      data_error: true,
      manpower: 19,
      note: "Typo check",
      source_tag: "real",
    },
  ],
  trend: "rising",
  threshold_pct: 15,
  threshold_tag: "estimated",
  high_wastage_days: 1,
  data_error_days: 1,
  total_input_kg: 400,
  total_output_kg: 370,
  total_wastage_kg: 50,
  avg_wastage_pct: 20,
  source_tag: "real",
};

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const width of [1280, 360]) {
  test(`factory wastage & consumption reports render SRS examples, trend, and highlights at ${width} px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 800 });

    await page.route("**/api/**", (route) => {
      const url = new URL(route.request().url());
      const p = url.pathname.replace("/api", "");
      if (p === "/factory/production/consumption") {
        const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
        if (q) {
          const rows = CONSUMPTION_REPORT.rows.filter(
            (r) => r.name.toLowerCase().includes(q) || (r.code ?? "").toLowerCase().includes(q),
          );
          return route.fulfill({
            json: {
              ...CONSUMPTION_REPORT,
              q,
              rows,
              total_kg: rows.reduce((acc, r) => acc + r.kg, 0),
            },
          });
        }
        return route.fulfill({ json: CONSUMPTION_REPORT });
      }
      if (p === "/factory/production/wastage") {
        return route.fulfill({ json: WASTAGE_REPORT });
      }
      if (p === "/alerts") {
        return route.fulfill({ json: { unread: 1, items: [] } });
      }
      if (p === "/company/summary") {
        return route.fulfill({ json: { has_sales: true, name: "Test Co", slug: "test" } });
      }
      return route.fulfill({ json: {} });
    });

    await page.addInitScript(() => {
      localStorage.setItem("ss_token", "t");
      localStorage.setItem(
        "ss_me",
        JSON.stringify({
          user_id: "u-mgmt",
          email: "mgmt@test.local",
          role: "company_user",
          company_id: "c",
          company_slug: "c",
        }),
      );
    });

    await page.goto("/company/factory");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Production reports");

    // Trend badge visible
    await expect(page.getByTestId("wastage-trend-badge")).toHaveText("Rising");
    await expect.poll(() => figureText(page, "kpi-high-wastage-days")).toBe("1");

    // SRS example 2: 200 -> 180 = 20 kg, 10%, OK
    const rowNormal = page.getByTestId("wastage-row-2026-12-18");
    await expect(rowNormal).toHaveAttribute("data-status", "ok");
    await expect(rowNormal).toContainText("20 kg");
    await expect(rowNormal).toContainText("10%");

    // SRS example 1: 100 -> 70 = 30 kg, 30%, High wastage highlight
    const rowHigh = page.getByTestId("wastage-row-2026-12-19");
    await expect(rowHigh).toHaveAttribute("data-status", "high_wastage");
    await expect(rowHigh).toContainText("30 kg");
    await expect(rowHigh).toContainText("30%");
    await expect(rowHigh).toContainText("High wastage");

    // Data error: 100 -> 120 = Data error flag, never negative
    const rowErr = page.getByTestId("wastage-row-2026-12-20");
    await expect(rowErr).toHaveAttribute("data-status", "data_error");
    await expect(rowErr).toContainText("Data error");
    await expect(rowErr.locator("td").nth(3)).toHaveText("–");
    await expect(rowErr.locator("td").nth(4)).toHaveText("–");
    await expect(rowErr).not.toContainText("-20 kg");
    await expect(rowErr).not.toContainText("-20%");

    // Consumption report table & charts present
    await expect(page.getByTestId("wastage-chart")).toBeVisible();
    await expect(page.getByTestId("consumption-chart")).toBeVisible();
    await expect(page.getByTestId("consumption-table")).toContainText("Palm Oil");
    await expect(page.getByTestId("consumption-table")).toContainText("Caustic Soda");
    await expect(page.getByTestId("export-wastage-csv")).toBeEnabled();
    await expect(page.getByTestId("export-consumption-csv")).toBeEnabled();

    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

// The average-wastage pill compares against the API's threshold_pct, never a typed-in number.
for (const [avg, word] of [[WASTAGE_REPORT.threshold_pct - 1, "On track"], [WASTAGE_REPORT.threshold_pct + 1, "Problem"]] as const) {
  test(`average wastage ${avg}% against a ${WASTAGE_REPORT.threshold_pct}% threshold reads "${word}"`, async ({ page }) => {
    await page.route("**/api/**", (route) => {
      const p = new URL(route.request().url()).pathname.replace("/api", "");
      if (p === "/factory/production/consumption") return route.fulfill({ json: CONSUMPTION_REPORT });
      if (p === "/factory/production/wastage") return route.fulfill({ json: { ...WASTAGE_REPORT, avg_wastage_pct: avg } });
      if (p === "/alerts") return route.fulfill({ json: { unread: 0, items: [] } });
      return route.fulfill({ json: {} });
    });
    await page.addInitScript(() => {
      localStorage.setItem("ss_token", "t");
      localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: "m@test.local", role: "company_user", company_id: "c", company_slug: "c" }));
    });
    await page.goto("/company/factory");
    const tile = page.getByTestId("factory-kpis").locator(":scope > div").filter({ hasText: "Average wastage" });
    await expect(tile.locator("[data-status]")).toHaveText(word);
  });
}
