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

const BOOK = {
  date_from: "2027-03-01", date_to: "2027-03-10", more: false, methods: { cash: 1200.5 }, with_salesmen: [{ id: 1, name: "Kamal", cash: 700 }],
  totals: { sales: 2000, received: 1200.5, handed_over: 500.5, credits: 0, to_company: 300, balance: 200.5 },
  entries: [
    { kind: "payment", id: "L7", at: "2027-03-10T05:00:00Z", amount: 1200.5, cash: 1200.5, party: "Rahim Store", salesman: "Kamal", method: "cash", reference: "slip 77", note: null, reversed: false, held_by: "salesman" },
    { kind: "hand_over", id: "H3", at: "2027-03-10T12:00:00Z", amount: 500.5, cash: 0, party: "Kamal", salesman: "Kamal", method: "cash", reference: null, note: null, reversed: false, held_by: null },
    { kind: "company_payment", id: "C2", at: "2027-03-10T13:00:00Z", amount: 300, cash: -300, party: null, salesman: null, method: "bank", reference: "TRX 9", note: null, reversed: false, held_by: null },
  ],
};
test("a dealer sees its own cash book in Bangla at 360 px, with no way to change it", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, "/dealer/cash", { role: "dealer", dealer_id: 1 }, (url) => url.pathname.endsWith("/trade/dealer/cash-book") ? { json: BOOK } : null);
  const book = page.getByTestId("dealer-cash");
  await expect(book).toContainText("১,২০০.৫");
  await expect(book).toContainText("slip 77");
  await expect(book).toContainText("Rahim Store");
  // taken by the salesman and handed over later is one income: the total counts it once
  await expect(page.getByTestId("cash-totals")).toContainText("১,২০০.৫");
  await expect(page.getByTestId("cash-totals")).not.toContainText("১,৭০১");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ক্যাশ খাতা");
  await expect(book.getByRole("button")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("a dealer without cash entries sees an empty note", async ({ page }) => {
  await open(page, "/dealer/cash", { role: "dealer", dealer_id: 1 }, (url) => url.pathname.endsWith("/trade/dealer/cash-book") ? { json: { ...BOOK, entries: [], methods: {}, with_salesmen: [], totals: { sales: 0, received: 0, handed_over: 0, credits: 0, to_company: 0, balance: 0 } } } : null);
  await expect(page.getByTestId("empty")).toBeVisible();
});
