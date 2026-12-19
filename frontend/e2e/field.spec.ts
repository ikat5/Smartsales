import { expect, test } from "@playwright/test";

// Smoke test of the lane C pages at phone width. Needs a company_user login in env (E2E_COMPANY_EMAIL, E2E_COMPANY_PASSWORD).
const USER = { email: process.env.E2E_COMPANY_EMAIL ?? "", password: process.env.E2E_COMPANY_PASSWORD ?? "" };
test.skip(!USER.email || !USER.password, "set E2E_COMPANY_EMAIL and E2E_COMPANY_PASSWORD");
test.use({ viewport: { width: 360, height: 740 } });

for (const [path, heading] of [["/company/field", "Markets"], ["/company/field/routes", "Field routes"], ["/company/field/salesmen", "Salesmen"]]) {
  test(`${path} loads at 360 px without errors or sideways scrolling`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/signin");
    await page.getByLabel("Email").fill(USER.email);
    await page.getByLabel("Password", { exact: true }).fill(USER.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/company/);
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await page.waitForSelector("[data-ready='1']");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}
