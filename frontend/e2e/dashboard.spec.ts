import { expect, test, type Page } from "@playwright/test";

// The management shell (grouped menu, drawer, Jump to) and the dashboard's "Attention today", with the API faked in the browser.
const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "simulated", has_sales: false, profile: {} };
const TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
const report = (rows: object[]) => ({ date_from: TODAY, date_to: TODAY, group: "overall", columns: [], rows: rows.map((r) => ({ source_tag: "simulated", ...r })) });

async function open(page: Page, answers: Record<string, unknown> = {}, broken: string[] = []) {
  await page.route("**/api/**", (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api", "");
    if (broken.includes(p)) return r.fulfill({ status: 500, json: { detail: "Server error" } });
    const json = answers[p] ?? (p === "/company" ? COMPANY : p === "/alerts" ? { unread: 0, items: [] } : p === "/factory/production" ? { day: TODAY, exists: true, output_kg: 700, wastage_pct: 9, high_wastage: false, threshold_pct: 15, source_tag: "simulated", recent_days: [] } : p.startsWith("/trade/reports") ? report([{ day: TODAY, lifted: 3, sales: 90000, cash_in: 50000 }]) : p.startsWith("/field/reports") ? report([{ assigned: 4, present: 3, late: 0 }]) : []);
    return r.fulfill({ json });
  });
  await page.addInitScript((me) => { localStorage.setItem("ss_token", "t"); localStorage.setItem("ss_me", JSON.stringify(me)); }, { user_id: "u", email: "m@test.local", role: "company_user", company_id: "c", company_slug: "c" });
  await page.goto("/company");
}

test("Jump to opens from the button and from Ctrl K, finds the cash book by 'money' and gives focus back on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const button = page.getByTestId("jump-to");
  await button.click();
  await page.getByPlaceholder(/Search pages/).fill("money");
  await expect(page.getByRole("option")).toHaveText(["Cash book"]);
  await page.getByPlaceholder(/Search pages/).fill("qzxv");
  await expect(page.getByText("Nothing matches")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search pages/).fill("cash");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/company/trade/cash");
});

test("the phone menu is a drawer with the same grouped pages, and the current page is always shown", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await expect(page.getByRole("navigation", { name: "You are here" })).toContainText("Dashboard");
  await expect(page.getByRole("link", { name: "Data update" })).toBeHidden();
  await page.getByTestId("menu").click();
  const menu = page.getByRole("dialog");
  for (const g of ["Plan", "Operate", "Data"]) await expect(menu.getByText(g, { exact: true }).first()).toBeVisible();
  await expect(menu.getByRole("link", { name: "Data update" })).toBeVisible();
  await menu.getByRole("link", { name: "Trade" }).click();
  await page.waitForURL("**/company/trade");
  await expect(page.getByRole("navigation", { name: "You are here" }).getByRole("link", { name: "Trade" })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("the dashboard answers first: problems in red before watch items, with a next action", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, { "/factory/production": { day: TODAY, exists: true, output_kg: 700, wastage_pct: 20.85, high_wastage: true, threshold_pct: 15, source_tag: "simulated", recent_days: [] }, "/field/reports/attendance": report([{ assigned: 6, present: 0, late: 0 }]) });
  const panel = page.getByTestId("attention");
  await expect(panel).toContainText("2 things need your attention today");
  const items = panel.locator("li");
  await expect(items.first()).toContainText("Wastage was 20.9%, above the 15% limit");
  await expect(items.first().locator("[data-status=problem]")).toBeVisible();
  await expect(items.nth(1).locator("[data-status=watch]")).toContainText("Watch");
  await expect(page.getByTestId("kpis")).toContainText("Sales today");
  await expect(page.getByTestId("next-step")).toBeVisible(); // no sales yet: the upload step stays below the ERP answer
  const [attBox, nextBox] = await Promise.all([panel.boundingBox(), page.getByTestId("next-step").boundingBox()]);
  expect(attBox!.y).toBeLessThan(nextBox!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("a part that fails to load is said so, never shown as all clear", async ({ page }) => {
  await open(page, {}, ["/trade/reports/daily-trade"]);
  const panel = page.getByTestId("attention");
  await expect(panel).toContainText("Could not load trade");
  await expect(panel).not.toContainText("Nothing needs attention today");
  await expect(panel.getByRole("button", { name: "Try again" })).toBeVisible();
});
