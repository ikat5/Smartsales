import { expect, test, type Page } from "@playwright/test";

// Z1: the Kohinoor demo company on the deployed site, one read-only check per lane. Adds, changes and deletes nothing:
//   E2E_BASE_URL=https://smartsales-web.onrender.com E2E_EMAIL=management@kohinoor.demo E2E_PASSWORD=... npx playwright test live-erp
// Optional: E2E_SR_PHONE and E2E_SR_PASSWORD also check the SR page at phone width.
const CO = { email: process.env.E2E_EMAIL ?? "", password: process.env.E2E_PASSWORD ?? "" };
const SR = { phone: process.env.E2E_SR_PHONE ?? "", password: process.env.E2E_SR_PASSWORD ?? "" };
test.skip(!CO.email || !CO.password, "set E2E_EMAIL and E2E_PASSWORD (the Kohinoor management login)");
test.setTimeout(180_000); // a free Render service sleeps; the first request wakes it

const rowsOf = (js: unknown): number => (Array.isArray(js) ? js.length : Object.values(js as object).find(Array.isArray)?.length ?? 0);
const MUST_REPORTS = ["/factory/production/consumption", "/factory/production/wastage", "/factory/sr-targets/report", "/factory/stock/adjustments",
  "/trade/dealers", "/trade/reports/dealer-lifting", "/trade/reports/sr-orders", "/trade/reports/top-sellers", "/trade/reports/primary-vs-secondary",
  "/field/markets", "/field/salesmen", "/field/assignments", "/field/reports/attendance"];

async function token(request: Page["request"], identifier: string, password: string) {
  const r = await request.post("/api/auth/login", { data: { identifier, password }, timeout: 90_000 });
  expect(r.status(), "sign-in").toBe(200);
  return (await r.json()).access_token as string;
}

test("every Must report of the three lanes has rows", async ({ request }) => {
  const headers = { Authorization: `Bearer ${await token(request, CO.email, CO.password)}` };
  for (const p of MUST_REPORTS) {
    const r = await request.get(`/api${p}`, { headers });
    expect(r.status(), p).toBe(200);
    expect(rowsOf(await r.json()), `${p} has rows`).toBeGreaterThan(0);
  }
});

test("management opens a page of each lane at 360 px; simulated numbers carry a badge", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/signin");
  await page.getByLabel("Email").fill(CO.email);
  await page.getByLabel("Password", { exact: true }).fill(CO.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/company", { timeout: 90_000 });
  for (const path of ["/company/factory", "/company/trade/reports/sr-orders", "/company/trade/dealers", "/company/field/attendance"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible({ timeout: 90_000 });
    await expect(page.locator("[data-tag='simulated']").first(), `${path} shows a simulated badge`).toBeVisible({ timeout: 90_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} overflow`).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});

test("an SR signs in by phone and opens today's route", async ({ page }) => {
  test.skip(!SR.phone || !SR.password, "set E2E_SR_PHONE and E2E_SR_PASSWORD");
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 24.8949, longitude: 91.8687 }); // the SR page is locked until location is shared
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/signin");
  await page.getByLabel("Email").fill(SR.phone); // the field takes an email or a mobile number
  await page.getByLabel("Password", { exact: true }).fill(SR.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/sr", { timeout: 90_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
