import { expect, test, type Page } from "@playwright/test";
import { openAs } from "./fake-api";

// The ⌘K command palette, with the API faked in the browser.
// Retries the shortcut until hydration has attached the listener.
const openPalette = async (p: Page) => { await p.getByTestId("jump-to").waitFor(); await expect(async () => { await p.keyboard.press("Control+k"); await expect(BOX(p)).toBeVisible({ timeout: 500 }); }).toPass(); };
const BOX = (p: Page) => p.getByPlaceholder(/Search pages/);

test("Control+K opens it; typing company stock and Enter opens the stock page", async ({ page }) => {
  await openAs(page, "company_user", "/company");
  await openPalette(page);
  await BOX(page).fill("company stock");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/company/factory/stock");
});

test("'light' switches the theme", async ({ page }) => {
  await openAs(page, "company_user", "/company", () => undefined, "dark");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await openPalette(page);
  await BOX(page).fill("light");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});

test("it does not open while typing in a field", async ({ page }) => {
  await openAs(page, "company_user", "/company");
  await page.evaluate(() => { const i = document.createElement("input"); i.id = "probe"; document.body.append(i); i.focus(); });
  await page.keyboard.press("Control+k");
  await expect(BOX(page)).toBeHidden();
});

test("Escape closes it and focus returns to the trigger", async ({ page }) => {
  await openAs(page, "company_user", "/company");
  await openPalette(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("jump-to")).toBeFocused();
});

for (const theme of ["dark", "light"] as const)
  for (const width of [1440, 390])
    test(`screenshot ${theme} ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openAs(page, "company_user", "/company", () => undefined, theme);
      await openPalette(page);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `test-results/shots/${theme}/${width}/command-palette.png` });
    });
