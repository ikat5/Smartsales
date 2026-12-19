import { expect, test, type Page } from "@playwright/test";
import { NAV } from "../src/lib/nav";

// Menus and empty pages of every role. The API is faked in the browser, so this needs no login and no database.
type Role = keyof typeof NAV;

async function openAs(page: Page, role: Role, path: string, hasSales = true) {
  await page.route("**/api/**", (r) => r.fulfill({ json: r.request().url().endsWith("/company") ? { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: hasSales, profile: {} } : [] }));
  await page.addInitScript((me) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify(me));
  }, { user_id: "u", email: `${role}@test.local`, role, company_id: "c", company_slug: "c" });
  await page.goto(path);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const isNew = (href: string) => !href.startsWith("/company") || /^\/company\/(factory|trade|field)/.test(href);

for (const role of Object.keys(NAV) as Role[]) {
  for (const width of [1280, 1024, 360]) {
    test(`${role}: every new menu entry opens its page at ${width} px`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width, height: 800 });
      for (const n of NAV[role].flatMap((x) => x.pages ?? [x]).filter((x) => isNew(x.href))) {
        await openAs(page, role, n.href);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        if (NAV[role].length > 1) await expect(page.locator("nav a[aria-current=page]:visible").last()).toHaveText(n.label);
        await expect(page.getByTestId("sign-out")).toBeInViewport({ ratio: 1 });
        expect(await overflow(page), `${n.href} overflow`).toBeLessThanOrEqual(0);
      }
      expect(errors).toEqual([]);
    });
  }
}

test("a role that opens another role's page is sent to its own area", async ({ page }) => {
  await openAs(page, "sr", "/company/trade");
  await page.waitForURL("**/sr");
  await openAs(page, "sr", "/admin");
  await page.waitForURL("**/sr");
});
