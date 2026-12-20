import { expect, test, type Page } from "@playwright/test";

// Dealer order inbox and print (B4). The API is faked in the browser, so this needs no login and no database.
const line = (product: string, qty: number, unit_price: number) => ({ product, qty, unit_price, total: qty * unit_price });
const order = (id: number, shop: string, market: string, route: string) => ({
  id, order_no: `270301-${id}`, status: "placed", delivery_day: "2027-03-02", shop, owner_name: "Rahim", phone: "+8801712345678",
  market, route, lines: [line("Biscuit", 10, 10.5), line("Chips", 4, 25)], total: 205,
});
const INBOX = {
  day: "2027-03-02", count: 3, total: 615,
  markets: [
    { id: 1, name: "Amber", routes: [{ id: 9, name: "R9", orders: [order(2, "Karim Store", "Amber", "R9")] }] },
    { id: 2, name: "Colony", routes: [{ id: 10, name: "R1", orders: [order(1, "Rahim Store", "Colony", "R1"), order(3, "Jamal Store", "Colony", "R1")] }] },
  ],
};

async function openInbox(page: Page, asked: string[] = []) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith("/trade/inbox")) {
      asked.push(url.search);
      return r.fulfill({ json: url.search ? { ...INBOX, markets: [], count: 0, total: 0, day: url.searchParams.get("day") } : INBOX });
    }
    if (url.pathname.endsWith("/trade/dealers/1")) return r.fulfill({ json: { id: 1, code: "D1", name: "Rahman", area: null, phone: null, address: null, markets: [], logins: [], source_tag: "real" } });
    return r.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "dealer", company_id: "c", company_slug: "c", dealer_id: 1 }));
  });
  await page.goto("/dealer");
}

test("dealer sees tomorrow's orders by market and route, in Bangla, at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openInbox(page);
  await expect(page.getByTestId("market")).toHaveCount(2);
  await expect(page.getByTestId("order")).toHaveCount(3);
  await expect(page.getByTestId("market").first()).toContainText("Amber");
  await expect(page.getByTestId("order").first()).toContainText("মালিক");
  await expect(page.getByTestId("day")).toHaveValue("2027-03-02");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("print gives one order per page and no menu; a day without orders says so", async ({ page }) => {
  const asked: string[] = [];
  await openInbox(page, asked);
  await expect(page.getByTestId("order")).toHaveCount(3);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("print-order")).toHaveCount(3);
  await expect(page.getByTestId("order").first()).toBeHidden(); // the screen lists stay off the paper
  await expect(page.getByTestId("print-order").first()).toBeVisible();
  await expect(page.locator("header").first()).toBeHidden();
  const pages = await page.getByTestId("print-sheet").locator("> div").evaluateAll((els) => els.map((e) => getComputedStyle(e).breakBefore));
  expect(pages).toEqual(["auto", "page", "page"]);
  await page.emulateMedia({ media: "screen" });
  await page.getByTestId("day").fill("2027-03-09");
  await expect(page.getByTestId("empty")).toBeVisible();
  expect(asked.at(-1)).toBe("?day=2027-03-09");
});
