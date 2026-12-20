import { expect, test, type Page, type Route } from "@playwright/test";
import type { CompanyRow } from "../src/lib/admin";

// Admin console with the API faked in the browser: navy bar, plain lists, zero company business data (NFR-02),
// update-window sentences, Base UI AlertDialog typed confirmation, keyboard Escape/Cancel, and 360 px phone layout.
const NOW = new Date("2026-12-20T10:00:00Z");
const IN_3_DAYS = new Date(NOW.getTime() + 2 * 86_400_000 + 3_600_000).toISOString();

const COMPANY: CompanyRow = {
  id: "co-1",
  slug: "kohinoor-chemical",
  name: "Kohinoor Chemical",
  created_at: "2026-12-01T06:00:00Z",
  users: 2,
  shops: 412,
  products: 38,
  sales_rows: 19400,
  sales_weeks: 70,
  last_upload: "2026-12-19T09:00:00Z",
  engines_done: 5,
  last_run: "2026-12-19T09:15:00Z",
};

const DETAIL = {
  company: COMPANY,
  users: [
    { id: "u-1", email: "manager@kohinoor.local", phone: "01711000001", role: "company_user", salesman_id: null, dealer_id: null, created_at: "2026-12-01T06:00:00Z" },
    { id: "u-2", email: null, phone: "01711000002", role: "production", salesman_id: null, dealer_id: null, created_at: "2026-12-02T06:00:00Z" },
  ],
  salesmen: [],
  dealers: [],
  uploads: [
    { kind: "sales", filename: "sales_w50.csv", rows: 980, status: "loaded", created_at: "2026-12-19T09:00:00Z" },
  ],
  engines: [
    { engine: "engine.forecast", status: "succeeded", finished_at: "2026-12-19T09:15:00Z" },
    { engine: "engine.hotspots", status: "succeeded", finished_at: "2026-12-19T09:15:00Z" },
    { engine: "engine.distribution", status: "succeeded", finished_at: "2026-12-19T09:15:00Z" },
    { engine: "engine.targets", status: "succeeded", finished_at: "2026-12-19T09:15:00Z" },
    { engine: "engine.routes", status: "succeeded", finished_at: "2026-12-19T09:15:00Z" },
  ],
  window: { interval_days: 7, last_update_at: "2026-12-16T09:00:00Z", next_update_at: IN_3_DAYS, open: false },
};

const ABOUT = {
  sources: {
    bbs: { title: "Bangladesh Census 2022", publisher: "BBS", url: "https://bbs.gov.bd", licence: "Public", as_of: "2022", use: "Population baseline" },
  },
};

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function openAdmin(page: Page, path: string, answer: (url: URL, r: Route) => unknown = () => undefined) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const out = answer(url, r);
    if (out === "__handled__") return;
    if (out !== undefined) return r.fulfill({ json: out });
    const p = url.pathname.replace("/api", "");
    if (p === "/admin/overview") {
      return r.fulfill({ json: { companies: [COMPANY], totals: { companies: 1, users: 2, admins: 1, with_data: 1, analysed: 1 } } });
    }
    if (p === `/admin/companies/${COMPANY.id}`) return r.fulfill({ json: DETAIL });
    if (p === "/about-data") return r.fulfill({ json: ABOUT });
    if (p === "/benchmarks") return r.fulfill({ json: { label: "public retail benchmark, not Sylhet data", items: [] } });
    return r.fulfill({ json: {} });
  });
  await page.addInitScript((me) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify(me));
  }, { user_id: "a-1", email: "admin@test.local", role: "admin", company_id: null, company_slug: null });
  await page.goto(path);
}

for (const width of [1440, 360]) {
  test(`admin overview: navy bar, plain list, create company toast hides password, zero business data at ${width} px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 800 });

    const companies = [COMPANY];
    await openAdmin(page, "/admin", (url, r) => {
      if (url.pathname === "/api/admin/overview") {
        return { companies, totals: { companies: companies.length, users: companies.reduce((s, c) => s + c.users, 0), admins: 1, with_data: 1, analysed: 1 } };
      }
      if (url.pathname === "/api/admin/companies" && r.request().method() === "POST") {
        const body = r.request().postDataJSON() as { name: string; slug: string };
        companies.push({ ...COMPANY, id: "co-2", name: body.name, slug: body.slug, users: 1, sales_rows: 0, engines_done: 0, last_upload: null, last_run: null });
        return { id: "co-2" };
      }
    });

    await expect(page.locator("[data-ready='1']")).toBeVisible();
    await expect(page.locator("header").first()).toHaveCSS("background-color", "rgb(2, 10, 63)");
    await expect(page.getByText("Admin console")).toBeVisible();
    await expect(page.getByTestId("companies").locator("th")).toHaveText(["Company", "Users", "Last upload"]);
    await expect(page.getByTestId("companies")).toContainText("Analysed");
    // NFR-02: zero company business metrics (shops/products/sales/weeks counts) anywhere on admin overview
    await expect(page.locator("main")).not.toContainText(/\b(412|19,400|19400|shops|products|sales rows|weeks)\b/i);
    expect(await overflow(page), `/admin overflow at ${width}px`).toBeLessThanOrEqual(0);

    await page.getByTestId("open-create").click();
    const f = page.getByTestId("create-company");
    await f.getByLabel("Company name").fill("Sylhet Foods");
    await f.getByLabel("Short id").fill("sylhet-foods");
    await f.getByLabel("First user's email").fill("owner@sylhetfoods.local");
    await f.getByTestId("create-company-submit").click();
    await expect(page.getByTestId("credentials")).toBeVisible();
    const pw = (await page.getByTestId("cred-password").textContent())!.trim();
    await expect(page.locator("[data-sonner-toast]").first()).toContainText("Sylhet Foods created");
    expect(await page.locator("[data-sonner-toaster]").textContent()).not.toContain(pw);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByTestId("companies").getByRole("link", { name: "Sylhet Foods" })).toBeVisible();
    expect(await overflow(page), `/admin after create overflow at ${width}px`).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

for (const width of [1440, 360]) {
  test(`company detail: update-window sentences, zero business data, no overflow at ${width} px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.install({ time: NOW });
    await page.setViewportSize({ width, height: 800 });

    let win = { ...DETAIL.window };
    await openAdmin(page, `/admin/companies/${COMPANY.id}`, (url, r) => {
      if (url.pathname === `/api/admin/companies/${COMPANY.id}` && r.request().method() === "GET") {
        return { ...DETAIL, window: win };
      }
      if (url.pathname === `/api/admin/companies/${COMPANY.id}/update-window` && r.request().method() === "PUT") {
        const body = r.request().postDataJSON() as { interval_days: number; reopen?: boolean };
        win = { ...win, interval_days: body.interval_days, open: Boolean(body.reopen) };
        return win;
      }
    });

    await expect(page.locator("[data-ready='1']")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(COMPANY.name);
    await expect(page.getByTestId("window")).toContainText("Next update opens in 3 days.");
    // NFR-02: zero company business data anywhere on company detail page (uploads row count 980 also hidden)
    await expect(page.locator("main")).not.toContainText(/\b(412|980|19,400|19400|shops|products|sales rows|weeks)\b/i);
    expect(await overflow(page), `company detail overflow at ${width}px`).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Allow an update now" }).click();
    await expect(page.getByTestId("window")).toContainText("The company can send an update now.");
    expect(errors).toEqual([]);
  });
}

test("destructive dialogs: Base UI AlertDialog, plain consequences, typed exact match, Escape/Cancel, double-press safe", async ({ page }) => {
  const errors: string[] = [];
  const nativeDialogs: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { nativeDialogs.push(d.message()); void d.dismiss(); });
  await page.setViewportSize({ width: 360, height: 800 });

  const deleted: string[] = [];
  let companyAlive = true;
  await openAdmin(page, `/admin/companies/${COMPANY.id}`, (url, r) => {
    const p = url.pathname.replace("/api", "");
    if (r.request().method() === "DELETE") {
      deleted.push(p);
      if (p === `/admin/companies/${COMPANY.id}`) companyAlive = false;
      return {};
    }
    if (p === "/admin/overview") {
      return { companies: companyAlive ? [COMPANY] : [], totals: { companies: companyAlive ? 1 : 0, users: companyAlive ? 2 : 0, admins: 1, with_data: companyAlive ? 1 : 0, analysed: companyAlive ? 1 : 0 } };
    }
  });

  await expect(page.locator("[data-ready='1']")).toBeVisible();
  const confirm = page.getByTestId("confirm-action");

  // 1. Delete all data: consequences list + disabled until exact name + Enter blocked + Escape cancels
  await page.getByTestId("delete-data").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("consequences")).toContainText("All shops, products and sales history");
  await expect(dialog.getByTestId("consequences")).toContainText("Kept: the company and its users");
  await expect(confirm).toBeDisabled();
  const input = page.getByLabel(`Type ${COMPANY.name} to confirm`);
  await input.fill(COMPANY.name.toLowerCase());
  await expect(confirm).toBeDisabled();
  await input.press("Enter");
  expect(deleted).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(deleted).toEqual([]);

  // 2. Delete company: Cancel closes without deleting
  await page.getByTestId("delete-company").click();
  await expect(dialog).toContainText("the company itself");
  await expect(confirm).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("users")).toContainText("manager@kohinoor.local");
  expect(deleted).toEqual([]);

  // 3. Remove user: safe default focus on Cancel + Escape closes without deleting
  await page.getByRole("button", { name: "Remove" }).first().click();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(deleted).toEqual([]);

  // 4. Delete all data: exact match with surrounding spaces unlocks and deletes data once
  await page.getByTestId("delete-data").click();
  await page.getByLabel(`Type ${COMPANY.name} to confirm`).fill(`  ${COMPANY.name} `);
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  expect(deleted).toEqual([`/admin/companies/${COMPANY.id}/data`]);

  // 5. Delete company: exact match + double-click deletes once and returns to /admin
  await page.getByTestId("delete-company").click();
  await page.getByLabel(`Type ${COMPANY.name} to confirm`).fill(COMPANY.name);
  await expect(confirm).toBeEnabled();
  await confirm.dblclick();
  await page.waitForURL(/\/admin$/);
  expect(deleted).toEqual([`/admin/companies/${COMPANY.id}/data`, `/admin/companies/${COMPANY.id}`]);
  expect(nativeDialogs).toEqual([]);
  expect(errors).toEqual([]);
});

test("admin data & licences page renders cleanly at 360 px with zero business data", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 360, height: 800 });
  await openAdmin(page, "/admin/data");
  await expect(page.locator("[data-ready='1']")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Data & licences");
  await expect(page.getByTestId("sources")).toContainText("Bangladesh Census 2022");
  expect(await overflow(page), "/admin/data overflow at 360px").toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
