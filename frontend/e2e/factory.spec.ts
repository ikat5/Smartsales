import { expect, test } from "@playwright/test";

// Smoke test for Lane A's SR targets page (faked API, no DB needed).
test("SR targets page renders report, form, and engine-targets link without overflow", async ({ page }) => {
  await page.route("**/api/**", (r) => {
    const u = r.request().url();
    if (u.endsWith("/company")) return r.fulfill({ json: { id: "c", slug: "c", name: "Test Co", source_tag: "real", has_sales: true, profile: {} } });
    if (u.includes("/alerts")) return r.fulfill({ json: { unread: 0, items: [] } });
    if (u.includes("/factory/sr-targets/report")) {
      return r.fulfill({
        json: {
          date_from: "2026-12-01",
          date_to: "2026-12-31",
          group: "overall",
          columns: [
            { key: "product", label: "Product", kind: "text" },
            { key: "target_qty", label: "Target", kind: "number" },
            { key: "ordered_qty", label: "Ordered", kind: "number" },
            { key: "ordered_pct", label: "Ordered %", kind: "pct" },
            { key: "delivered_qty", label: "Delivered", kind: "number" },
            { key: "delivered_pct", label: "Delivered %", kind: "pct" },
          ],
          rows: [{ product: "Fast Wash", target_qty: 100, ordered_qty: 60, ordered_pct: 60, delivered_qty: 45, delivered_pct: 45, source_tag: "real" }],
        },
      });
    }
    if (u.includes("/factory/sr-targets")) {
      return r.fulfill({
        json: {
          month: "2026-12-01",
          items: [],
          salesmen: [{ id: 1, ext_id: "SR-1", name: "Hasan", phone: "+8801711000001" }],
          products: [{ id: 1, sku: "SKU-1", name: "Fast Wash" }],
        },
      });
    }
    return r.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: "co@test.local", role: "company_user", company_id: "c", company_slug: "c" }));
  });
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/company/factory/targets");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("SR targets");
    await expect(page.getByTestId("report-table")).toContainText("60%");
    await expect(page.getByRole("link", { name: /engine shop targets/i })).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  }
});
