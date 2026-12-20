import { expect, test } from "@playwright/test";

// The home page needs no login and no API. With JavaScript off, everything is still there at first paint.
const STEPS = ["Your sales data", "8-week forecast", "Hotspots", "Cheapest delivery", "Targets & routes"];
const FACTS = [["3", "CSV files to start"], ["6", "analyses from one click"], ["8 weeks", "forecast, with a likely range"], ["4", "districts, down to every ward"], ["7 days", "between plan updates"]];

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("shows the headline, every journey step and every fact with its number", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Sylhet Division");
    const journey = page.getByRole("list", { name: "From your data to a weekly plan" });
    for (const s of STEPS) await expect(journey).toContainText(s);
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
  test(`the hero and journey fit ${w} x ${h} and nothing scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/");
    const last = page.getByRole("list", { name: "From your data to a weekly plan" }).locator("svg").last();
    const box = await last.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(h);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("with reduced motion the journey path is drawn complete", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const name = await page.locator(".journey-path").first().evaluate((el) => getComputedStyle(el).animationName);
  expect(name).toBe("none");
});

test("signed out, the sign-in buttons go to /signin", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByTestId("header-signin")).toHaveAttribute("href", "/signin");
  await expect(page.getByRole("link", { name: "Sign in to your workspace" })).toHaveAttribute("href", "/signin");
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
