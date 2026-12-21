import { expect, test, type Page, type Route } from "@playwright/test";

// NumberFlow draws digit wheels, so its textContent is "0123456789"; read the value it announces instead.
// shortcut: reads the element's private _data, switch to toHaveAccessibleName if Playwright learns ElementInternals roles.
const figureText = (page: Page, testId: string) =>
  page.getByTestId(testId).locator("number-flow-react").evaluate((el) => (el as unknown as { _data: { valueAsString: string } })._data.valueAsString);

const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };

const LEDGER = {
  date_from: "2026-12-14",
  date_to: "2026-12-20",
  summary: [
    {
      product_id: 1,
      sku: "SIM-SOAP-75",
      product: "Demo Herbal Soap 75g",
      opening: 20,
      produced: 100,
      delivered: 50,
      damaged: 5,
      returned: 0.5,
      closing: 65.5,
      delivery_rate_pct: 50.0,
      avg_daily_lifted: 18.714,
      days_of_cover: 3.5,
      cover_status: "at_risk",
      runout_risk: true,
      monthly_holding_cost: 3078.5,
      risk_tag: "estimated",
      source_tag: "simulated",
    },
    {
      product_id: 2,
      sku: "NO-CASE-1",
      product: "Unpacked Balm",
      opening: 0,
      produced: 0,
      delivered: 0,
      damaged: 0,
      returned: null,
      closing: 0,
      delivery_rate_pct: null,
      avg_daily_lifted: 0.0,
      days_of_cover: null,
      cover_status: "no_recent_lifting",
      runout_risk: false,
      monthly_holding_cost: null,
      risk_tag: "estimated",
      source_tag: "real",
    },
  ],
  daily: [
    {
      day: "2026-12-19",
      product_id: 1,
      sku: "SIM-SOAP-75",
      product: "Demo Herbal Soap 75g",
      opening: 20,
      produced: 100,
      sold: 0,
      damaged: 0,
      returned: 0,
      closing: 120,
      count_reset: false,
      source_tag: "simulated",
    },
    {
      day: "2026-12-20",
      product_id: 1,
      sku: "SIM-SOAP-75",
      product: "Demo Herbal Soap 75g",
      opening: 120,
      produced: 0,
      sold: 50,
      damaged: 5,
      returned: 0.5,
      closing: 65.5,
      count_reset: false,
      source_tag: "simulated",
    },
  ],
  totals: {
    opening: 20,
    produced: 100,
    delivered: 50,
    damaged: 5,
    returned: 0.5,
    closing: 65.5,
    delivery_rate_pct: 50.0,
    at_risk_count: 1,
    total_monthly_holding_cost: 3078.5,
    holding_pct_year: 23.5,
    lead_days: 4.0,
    risk_tag: "estimated",
    source_tag: "simulated",
  },
  warnings: [
    {
      product_id: 2,
      sku: "NO-CASE-1",
      name: "Unpacked Balm",
      returned_pieces: 12,
      message: "Missing case_size: cannot convert returned pieces to cartons",
    },
  ],
  products: [
    { id: 1, sku: "SIM-SOAP-75", name: "Demo Herbal Soap 75g", case_size: 60 },
    { id: 2, sku: "NO-CASE-1", name: "Unpacked Balm", case_size: null },
  ],
};

const ADJUSTMENTS = {
  items: [
    {
      id: 11,
      day: "2026-12-20",
      product_id: 1,
      sku: "SIM-SOAP-75",
      product: "Demo Herbal Soap 75g",
      kind: "damaged",
      cartons: 5,
      note: "Torn cartons",
      source_tag: "simulated",
    },
  ],
  products: LEDGER.products,
};

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function openStock(page: Page, onPost?: (body: unknown) => void) {
  await page.route("**/api/**", (r: Route) => {
    const url = new URL(r.request().url());
    const p = url.pathname.replace("/api", "");
    if (p === "/company") return r.fulfill({ json: COMPANY });
    if (p === "/alerts") return r.fulfill({ json: { unread: 0, items: [] } });
    if (p === "/factory/stock/ledger" && url.searchParams.get("format") === "csv") {
      return r.fulfill({
        status: 200,
        contentType: "text/csv; charset=utf-8",
        body: "\ufeffSKU,Product,Opening (ctn),Produced (ctn),Delivered (ctn),Damaged (ctn),Returned (ctn),Closing (ctn),Delivery rate (%),Source\nSIM-SOAP-75,Demo Herbal Soap 75g,20,100,50,5,0.5,65.5,50.0,simulated\n",
      });
    }
    if (p === "/factory/stock/ledger") return r.fulfill({ json: LEDGER });
    if (p === "/factory/stock/adjustments" && r.request().method() === "POST") {
      const body = r.request().postDataJSON();
      onPost?.(body);
      return r.fulfill({
        status: 201,
        json: { id: 12, ...body, sku: "SIM-SOAP-75", product: "Demo Herbal Soap 75g", source_tag: "real" },
      });
    }
    if (p === "/factory/stock/adjustments") return r.fulfill({ json: ADJUSTMENTS });
    return r.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem(
      "ss_me",
      JSON.stringify({ user_id: "u", email: "mgmt@test.local", role: "company_user", company_id: "c", company_slug: "c" }),
    );
  });
  await page.goto("/company/factory/stock");
}

for (const width of [1280, 360]) {
  test(`company stock ledger shows SRS 6.3 50% delivery rate, warnings, daily toggle and adjustment form at ${width} px`, async ({ page }) => {
    const errors: string[] = [];
    const posted: unknown[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 800 });
    await openStock(page, (b) => posted.push(b));

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Company stock");
    await expect(page.getByTestId("delivery-rate")).toHaveText("50%");
    await expect.poll(() => figureText(page, "at-risk-count")).toBe("1");
    await expect.poll(() => figureText(page, "monthly-holding-cost")).toBe("৳3,079");
    await expect(page.getByTestId("runout-risk-1")).toContainText("3.5 d");
    await expect(page.getByTestId("runout-risk-1")).toContainText("At risk");
    await expect(page.getByTestId("ledger-table")).toContainText("Demo Herbal Soap 75g");
    await expect(page.getByTestId("ledger-table")).toContainText("65.5");
    await expect(page.getByTestId("ledger-table")).toContainText("No recent lifting");
    await expect(page.getByTestId("ledger-table")).toContainText("৳3,079");
    await expect(page.getByTestId("case-size-warnings")).toBeVisible();

    // Switch to daily breakdown
    await page.getByTestId("ledger-view").getByText("Daily breakdown").click();
    await expect(page.getByTestId("daily-table")).toContainText("120");

    // Submit a damaged stock adjustment
    await page.getByTestId("adj-cartons").fill("3");
    await page.getByTestId("adj-note").fill("Wet boxes");
    await page.getByTestId("adj-submit").click();
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0]).toMatchObject({ product_id: 1, kind: "damaged", cartons: 3, note: "Wet boxes" });

    expect(await overflow(page), `overflow at ${width}px`).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
