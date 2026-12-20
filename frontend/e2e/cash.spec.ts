import { expect, test, type Page } from "@playwright/test";

// Dealer cash book and the daily trade summary (B3). The API is faked in the browser: no login, no database.
const DEALERS = [{ id: 1, code: "D1", name: "Rahman Traders" }, { id: 2, code: "D2", name: "Karim Store" }];
const ENTRY = { id: 7, day: "2027-03-10", dealer_id: 1, dealer_code: "D1", dealer: "Rahman Traders", cash_in: 1200.5, cash_out: 20, note: "cheque 77", source_tag: "real" };
const DAILY = { rows: [{ day: "2027-03-10", lifted: 2, cartons: 5, sales: 500, cash_in: 200, cash_out: 20 }] };

async function open(page: Page, path: string, me: object, handle: (url: URL, method: string) => { status?: number; json: unknown } | null) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const own = handle(url, r.request().method());
    if (own) return r.fulfill({ status: own.status ?? 200, json: own.json });
    const company = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };
    return r.fulfill({ json: url.pathname.endsWith("/company") ? company : url.pathname.endsWith("/alerts") ? { unread: 0, items: [] } : [] });
  });
  await page.addInitScript((m) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, company_id: "c", company_slug: "c", ...m }));
  }, me);
  await page.goto(path);
}

test("management sees today's summary, adds an entry and deletes one, at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const posted: unknown[] = [];
  let deleted = 0;
  await open(page, "/company/trade/cash", { role: "company_user" }, (url, method) => {
    if (url.pathname.endsWith("/trade/dealers")) return { json: DEALERS };
    if (url.pathname.endsWith("/reports/daily-trade")) return { json: DAILY };
    if (url.pathname.endsWith("/trade/cash") && method === "POST") { posted.push(url.pathname); return { status: 201, json: ENTRY }; }
    if (url.pathname.endsWith("/trade/cash") && method === "GET") return { json: { entries: [ENTRY], cash_in: 1200.5, cash_out: 20 } };
    if (url.pathname.endsWith("/trade/cash/7")) { deleted += 1; return { status: 204, json: null }; }
    return null;
  });
  await expect(page.getByTestId("today")).toContainText("2");
  await expect(page.getByTestId("today")).toContainText("৳ 500.00");
  await expect(page.getByTestId("cash-entries")).toContainText("1,200.50");
  await page.getByTestId("save-cash").click(); // nothing picked yet
  await expect(page.getByText("Pick a dealer.")).toBeVisible();
  await page.getByTestId("cash-dealer").selectOption("1");
  await page.getByTestId("cash-in").fill("1.234");
  await page.getByTestId("save-cash").click();
  await expect(page.getByText("at most 2 decimals")).toBeVisible();
  await page.getByTestId("cash-in").fill("150");
  await page.getByTestId("save-cash").click();
  await expect(page.getByText("Saved.")).toBeVisible();
  expect(posted).toHaveLength(1);
  await page.getByTestId("delete-cash").click();
  await expect.poll(() => deleted).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("the cash book says why it cannot load", async ({ page }) => {
  await open(page, "/company/trade/cash", { role: "company_user" }, (url) =>
    url.pathname.endsWith("/trade/dealers") ? { json: DEALERS } : url.pathname.endsWith("/reports/daily-trade") ? { json: DAILY } : url.pathname.endsWith("/trade/cash") ? { status: 500, json: { detail: "The database did not answer." } } : null);
  await expect(page.getByText("The database did not answer.")).toBeVisible();
});

test("a dealer sees its own cash book in Bangla at 360 px, with no way to change it", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, "/dealer/cash", { role: "dealer", dealer_id: 1 }, (url) =>
    url.pathname.endsWith("/trade/cash") ? { json: { entries: [ENTRY], cash_in: 1200.5, cash_out: 20 } } : null);
  await expect(page.getByTestId("dealer-cash")).toContainText("1,200.50");
  await expect(page.getByTestId("dealer-cash")).toContainText("cheque 77");
  // in and out differ by sign, word and colour, never by colour alone
  const inn = page.getByTestId("dealer-cash").locator('[data-kind="in"]');
  const out = page.getByTestId("dealer-cash").locator('[data-kind="out"]');
  await expect(inn).toContainText("+ ৳1,200.50");
  await expect(inn).toContainText("জমা");
  await expect(out).toContainText("− ৳20.00");
  await expect(out).toContainText("ফেরত");
  expect(await inn.evaluate((e) => getComputedStyle(e).color)).not.toBe(await out.evaluate((e) => getComputedStyle(e).color));
  await expect(page.getByTestId("cash-totals")).toContainText("৳1,200.50");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ক্যাশ খাতা");
  await expect(page.getByTestId("dealer-cash").getByRole("button")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("a dealer without cash entries sees an empty note", async ({ page }) => {
  await open(page, "/dealer/cash", { role: "dealer", dealer_id: 1 }, (url) => url.pathname.endsWith("/trade/cash") ? { json: { entries: [], cash_in: 0, cash_out: 0 } } : null);
  await expect(page.getByTestId("empty")).toBeVisible();
});
