import { expect, test } from "@playwright/test";

// The home page needs no login and no API. With JavaScript off, everything is still there at first paint.
const FACTS = [["3", "CSV files to start"], ["6", "analyses from one click"], ["8 weeks", "forecast, with a likely range"]];
test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("shows the headline and every fact with its number", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Move every carton before the market opens.");
    const facts = page.getByTestId("fact");
    await expect(facts).toHaveCount(FACTS.length);
    for (const [i, [n, label]] of FACTS.entries()) {
      await expect(facts.nth(i)).toContainText(n);
      await expect(facts.nth(i)).toContainText(label);
    }
    await expect(page.locator("[data-reveal]")).toHaveCount(0);
  });

  test("labels every demo screen as demo data", async ({ page }) => {
    await page.goto("/");
    const shots = page.locator("figure");
    expect(await shots.count()).toBeGreaterThan(0);
    for (const f of await shots.all()) await expect(f).toContainText("Demo data");
  });
});

for (const [w, h] of [[360, 800], [1440, 900]]) {
  test(`the headline and the Open Salesgate button fit ${w} x ${h} and nothing scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/");
    const link = page.getByRole("link", { name: "Open Salesgate" });
    // Magnetic swaps its wrapper after hydration, so the box is null for a moment on a slower first paint.
    await expect.poll(async () => { const b = await link.boundingBox(); return b ? b.y + b.height : null; }).toBeLessThanOrEqual(h);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}
test("with reduced motion the magnetic button does not move", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const cta = page.getByRole("link", { name: "Open Salesgate" });
  const box = (await cta.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 20);
  await page.waitForTimeout(300);
  expect(await cta.boundingBox()).toEqual(box);
});
test("the phone shows the SR screenshot of the current theme", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator('img[src*="sr-light"]')).toBeHidden();
  await page.getByRole("button", { name: /light theme/ }).click();
  await expect(page.locator('img[src*="sr-light"]')).toBeVisible();
});
test("signed out, the sign-in buttons go to /signin", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByTestId("header-signin")).toHaveAttribute("href", "/signin");
  await expect(page.getByRole("link", { name: "Open Salesgate" })).toHaveAttribute("href", "/signin");
});

test("keyboard navigation reaches controls with visible focus and opens /signin", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const headerSignIn = page.getByTestId("header-signin");
  // Tab through brand link, 3 nav links, and header sign-in CTA
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Tab");
    if (await headerSignIn.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(headerSignIn).toBeFocused();
  const outline = await headerSignIn.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(outline.style).not.toBe("none");
  expect(outline.width).toBeGreaterThanOrEqual(2);
  await page.keyboard.press("Enter");
  await page.waitForURL("**/signin");
});
