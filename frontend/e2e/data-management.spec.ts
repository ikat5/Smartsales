import { expect, test } from "@playwright/test";
import data from "./fixtures/data-management.json" with { type: "json" }; // answers of the real API for the small test company
import { openAs, type Answer } from "./fake-api";

const ANSWERS = data as Record<string, unknown>;
const path = (url: URL) => url.pathname.replace(/^.*\/api/, "");
const answer: Answer = (url) => ANSWERS[path(url).replace(/^(\/data\/(?:products|orders))\/\d+$/, "$1/1")];
const PAGES = ["", "/products", "/products/1", "/shops", "/shops/1", "/dealers", "/dealers/1", "/salesmen", "/salesmen/1", "/orders", "/orders/1", "/conditions", "/campaigns", "/quality", "/weekly"];

for (const width of [1280, 360]) {
  test(`every data page shows its data and fits at ${width} px`, async ({ page }) => {
    const faults: string[] = [];
    page.on("pageerror", (e) => faults.push(e.message));
    await page.setViewportSize({ width, height: 800 });
    await openAs(page, "company_user", "/company/data", answer);
    for (const p of PAGES) {
      await page.goto(`/company/data${p}`);
      await expect(page.locator("table, [data-testid=data-cards]").first(), p).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), p).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/data${p.replaceAll("/", "-")}-${width}.png`, fullPage: true });
    }
    expect(faults).toEqual([]);
  });
}

test("a product opens from the list and leads to its orders", async ({ page }) => {
  const asked: string[] = [];
  await openAs(page, "company_user", "/company/data", (url, r) => { asked.push(path(url) + url.search); return answer(url, r); });
  await page.getByRole("navigation").getByRole("link", { name: "Products", exact: true }).first().click();
  await page.getByTestId("products-table").getByRole("link", { name: "Cold Cream 50 g" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cold Cream 50 g");
  await expect(page.getByTestId("product-cards")).toContainText("13 pcs");
  await expect(page.getByTestId("lines-table")).toContainText("Delivered");
  expect(asked.some((a) => /^\/data\/table\/lines\?product_id=\d+/.test(a))).toBe(true);
  await page.getByTestId("lines-table").getByRole("link").first().click();
  await expect(page.getByTestId("order-history")).toBeVisible();
});

test("filters, search, sorting and files ask the server", async ({ page }) => {
  const asked: string[] = [];
  await openAs(page, "company_user", "/company/data/orders", (url, r) => { asked.push(path(url) + url.search); return answer(url, r); });
  await expect(page.getByTestId("lines-table")).toBeVisible();
  await page.getByLabel("From").fill("2027-03-01");
  await expect.poll(() => asked.at(-1)).toContain("date_from=2027-03-01");
  await page.getByRole("button", { name: "More filters" }).click();
  await page.getByTestId("filter-status").selectOption("cancelled");
  await expect.poll(() => asked.at(-1)).toContain("status=cancelled");
  await page.getByRole("button", { name: "Sort by Ordered" }).click();
  await expect.poll(() => asked.at(-1)).toContain("sort=ordered&desc=true");
  await page.getByRole("searchbox").fill("Rahim");
  await expect.poll(() => asked.at(-1)).toContain("q=Rahim");
  await page.getByTestId("lines-xlsx").click();
  await expect.poll(() => asked.at(-1)).toContain("format=xlsx");
  expect(asked.at(-1)).toContain("status=cancelled"); // the file has the same rows as the page
  await page.getByTestId("clear-filters").click();
  await expect.poll(() => asked.at(-1)).not.toContain("status=");
});

test("failed work is shown with its error and tried again", async ({ page }) => {
  const sent: unknown[] = [];
  await openAs(page, "company_user", "/company/data/quality", (url, r) => {
    if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); return { again: 1, worked: 1 }; }
    return answer(url, r);
  });
  await expect(page.getByTestId("events-table")).toContainText("example of a failed step");
  await page.getByTestId("retry-one").first().click();
  await expect(page.getByText("1 tried again, 1 worked off now")).toBeVisible();
  await page.getByTestId("issue-no_launch").click();
  await expect(page.getByTestId("lines-table")).toBeVisible();
  await page.getByTestId("retry-all").click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual({ ids: null });
});

test("loading fails and says so; an empty company gets a clear page", async ({ page }) => {
  await openAs(page, "company_user", "/company/data/shops", (url) => (path(url) === "/data/table/shops" ? { columns: [], rows: [], total: 0, limit: 50, offset: 0 } : answer(url, undefined as never)));
  await expect(page.getByTestId("empty")).toContainText("Nothing to show");
  await page.unrouteAll();
  await page.route("**/api/data/**", (r) => r.fulfill({ status: 500, json: { detail: "Something went wrong on the server." } }));
  await page.reload();
  await expect(page.getByRole("alert").first()).toContainText("Something went wrong on the server.");
});
