import { expect, test, type Page, type Route } from "@playwright/test";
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

async function open(page: Page, path: string, report: (url: URL, r: Route) => { status?: number; json: unknown }, me: object = { role: "company_user" }) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (/\/(trade|field)\//.test(url.pathname)) return r.fulfill(report(url, r));
    const company = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };
    return r.fulfill({ json: url.pathname.endsWith("/company") ? company : url.pathname.endsWith("/alerts") ? { unread: 0, items: [] } : [] });
  });
  await page.addInitScript((m) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: "m@test.local", company_id: "c", company_slug: "c", ...m }));
  }, me);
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

const DEALER = { id: 1, code: "D1", name: "Rahman Traders", area: "Amberkhana", phone: "+8801712345678", address: null, markets: [], logins: [] as string[], source_tag: "simulated" };

for (const width of [1280, 360]) {
  test(`management adds a dealer, links a market and makes a login at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    let dealers: (typeof DEALER)[] = [DEALER];
    const sent: unknown[] = [];
    await open(page, "/company/trade/dealers", (url, r) => {
      if (url.pathname.endsWith("/field/markets")) return { json: [{ id: 5, name: "Colony Bazar", dealer_id: 1 }] };
      if (url.pathname.endsWith("/trade/territories")) return { json: { dealers: [{ id: 1, code: "D1", name: DEALER.name, active: true, lon: null, lat: null, near: { lon: 91.87, lat: 24.9 } }], markets: [], areas: [], waiting: [], history: [] } };
      if (r.request().method() === "GET") return { json: dealers };
      const path = url.pathname.split("/trade")[1];
      const body = r.request().postDataJSON();
      sent.push([path, body]);
      if (body.code === "D1") return { status: 409, json: { detail: "Dealer code D1 already exists." } };
      const made = { ...DEALER, id: 2, code: "D2", name: "Karim Store", logins: body.password ? ["+8801711111111"] : [] };
      dealers = [DEALER, made];
      return { json: made };
    });
    await expect(page.getByTestId("no-place")).toContainText(`Set the place of ${DEALER.name}`);
    await page.getByTestId("add-dealer").click();
    const form = page.getByTestId("dealer-form");
    await form.getByLabel("Dealer code").fill("D1");
    await form.getByLabel("Name").fill("Karim Store");
    await form.getByRole("button", { name: "Add dealer" }).click();
    await expect(page.getByText("Dealer code D1 already exists.")).toBeVisible();
    await form.getByLabel("Dealer code").fill("D2");
    await form.getByRole("button", { name: "Add dealer" }).click();
    await expect(page.getByTestId("markets")).toContainText("now with Rahman Traders");
    await page.getByLabel("Colony Bazar").check();
    await page.getByTestId("save-markets").click();
    await expect(page.getByText("Markets saved.")).toBeVisible();
    expect(sent.at(-1)).toEqual(["/dealers/2/markets", { market_ids: [5] }]);
    await page.getByLabel("Mobile number to sign in").fill("01711111111");
    await page.getByRole("button", { name: "Create login" }).click();
    await expect(page.getByTestId("cred-phone")).toHaveText("01711111111");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.getByLabel("Search", { exact: true }).fill("rahman");
    await expect(page.getByTestId("dealers")).not.toContainText("Karim Store");
  });
}

test("a dealer sees their own profile in Bangla", async ({ page }) => {
  await open(page, "/dealer/orders", (url) => (url.pathname.endsWith("/trade/dealers/1") ? { json: DEALER } : { status: 403, json: { detail: "no" } }), { role: "dealer", dealer_id: 1 });
  await expect(page.getByTestId("dealer-profile")).toContainText("Amberkhana");
  await expect(page.getByTestId("dealer-profile")).toContainText("এলাকা");
});

// B2: lifting entry. The amount follows the cartons and an edited amount is sent as typed.
for (const width of [1280, 360]) {
  test(`lifting form prices cartons and saves the lines at ${width} px`, async ({ page }) => {
    const form = {
      dealer: { id: 7, code: "D1", name: "Rahim" }, day: "2026-12-20", total: 0,
      lines: [
        { product_id: 1, sku: "P1", name: "Soap", case_size: 24, ptr: 10.5, cartons: null, amount: null },
        { product_id: 2, sku: "NP", name: "Gift", case_size: null, ptr: null, cartons: null, amount: null },
      ],
    };
    let saved: unknown = null;
    await page.setViewportSize({ width, height: 800 });
    await open(page, "/company/trade/lifting", (url, r) => {
      if (r.request().method() === "PUT") { saved = r.request().postDataJSON(); return { json: form }; }
      return { json: url.pathname.endsWith("/dealers") ? [{ id: 7, code: "D1", name: "Rahim", area: null, phone: null, address: null, markets: [], logins: [] }] : form };
    });
    await page.getByTestId("lifting-dealer").selectOption("7");
    await page.getByLabel("Cartons of Soap").fill("3");
    await expect(page.getByLabel("Amount of Soap")).toHaveValue("756");
    await page.getByLabel("Cartons of Gift").fill("1");
    await page.getByTestId("save-lifting").click();
    await expect(page.getByRole("alert").filter({ hasText: "Gift: has no price" })).toBeVisible();
    await page.getByLabel("Amount of Gift").fill("50");
    await expect(page.getByTestId("lifting-total")).toContainText("806.00");
    await page.getByTestId("save-lifting").click();
    await expect(page.getByText("Saved.")).toBeVisible();
    expect(saved).toMatchObject({ dealer_id: 7, lines: [{ product_id: 1, cartons: 3 }, { product_id: 2, cartons: 1, amount: 50 }] });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}
