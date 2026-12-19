import { expect, test, type Page } from "@playwright/test";
import { TRADE_REPORTS } from "../src/lib/trade";

// The trade reports of management. The API is faked in the browser, so this needs no login and no database.
const DATES = { date_from: "2026-12-20", date_to: "2026-12-20" };
const ORDERS = {
  ...DATES, group: "person",
  columns: [["sr", "SR", "text"], ["sr_phone", "Mobile", "text"], ["market", "Market", "text"], ["order_id", "Orders", "number"], ["qty", "Pieces", "number"], ["value", "Order value", "money"]].map(([key, label, kind]) => ({ key, label, kind })),
  rows: [
    { sr: "Hasan", sr_phone: "01711000001", market: "Colony Bazar", order_id: 2, qty: 19, value: 12500, source_tag: "simulated" },
    { sr: "Karim", sr_phone: "01711000002", market: "Station Bazar", order_id: 0, qty: 0, value: 0, source_tag: "simulated" },
  ],
};

async function open(page: Page, path: string, report: (url: URL) => { status?: number; json: unknown }) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.includes("/trade/reports/")) return r.fulfill(report(url));
    const company = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };
    return r.fulfill({ json: url.pathname.endsWith("/company") ? company : url.pathname.endsWith("/alerts") ? { unread: 0, items: [] } : [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: "m@test.local", role: "company_user", company_id: "c", company_slug: "c" }));
  });
  await page.goto(path);
}

for (const width of [1280, 360]) {
  test(`every trade report opens from the Trade page at ${width} px`, async ({ page }) => {
    const asked: string[] = [];
    await page.setViewportSize({ width, height: 800 });
    await open(page, "/company/trade", (url) => { asked.push(url.pathname.split("/").pop() + url.search); return { json: ORDERS }; });
    for (const r of TRADE_REPORTS) {
      await page.getByRole("link", { name: r.title }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(r.title);
      await expect(page.getByTestId("report-table")).toContainText("৳12,500");
      await expect(page.getByTestId("group")).toHaveCount(r.group ? 1 : 0);
      expect(asked.at(-1)).toBe(`${r.name}?group=${r.group ?? "overall"}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await page.getByTestId("back").click();
    }
  });
}

test("a report that cannot load says why", async ({ page }) => {
  await open(page, "/company/trade/reports/sr-orders", () => ({ status: 500, json: { detail: "The database did not answer." } }));
  await expect(page.getByText("The database did not answer.")).toBeVisible();
});

test("an unknown report is not found", async ({ page }) => {
  await open(page, "/company/trade/reports/nothing", () => ({ json: ORDERS }));
  await expect(page.getByText("404")).toBeVisible();
});
