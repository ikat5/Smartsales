import { expect, test, type Page } from "@playwright/test";

// The management shell (grouped menu, drawer, Jump to) and the dashboard's "Attention today", with the API faked in the browser.
const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "simulated", has_sales: false, profile: {} };
const TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
const report = (rows: object[]) => ({ date_from: TODAY, date_to: TODAY, group: "overall", columns: [], rows: rows.map((r) => ({ source_tag: "simulated", ...r })) });

async function open(page: Page, answers: Record<string, unknown> = {}, broken: string[] = []) {
  await page.route("**/api/**", (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api", "");
    if (broken.includes(p)) return r.fulfill({ status: 500, json: { detail: "Server error" } });
    const json = answers[p] ?? (p === "/company" ? COMPANY : p === "/alerts" ? { unread: 0, items: [] } : p === "/factory/production" ? { day: TODAY, exists: true, output_kg: 700, wastage_pct: 9, high_wastage: false, threshold_pct: 15, source_tag: "simulated", recent_days: [] } : p.startsWith("/trade/reports") ? report([{ day: TODAY, lifted: 3, sales: 90000, cash_in: 50000 }]) : p.startsWith("/field/reports") ? report([{ assigned: 4, present: 3, late: 0 }]) : []);
    return r.fulfill({ json });
  });
  await page.addInitScript((me) => { localStorage.setItem("ss_token", "t"); localStorage.setItem("ss_me", JSON.stringify(me)); }, { user_id: "u", email: "m@test.local", role: "company_user", company_id: "c", company_slug: "c" });
  await page.goto("/company");
}

test("Jump to opens from the button and from Ctrl K, finds the cash book by 'money' and gives focus back on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const button = page.getByTestId("jump-to");
  await button.click();
  await page.getByPlaceholder(/Search pages/).fill("money");
  await expect(page.getByRole("option")).toHaveText(["Cash book"]);
  await page.getByPlaceholder(/Search pages/).fill("qzxv");
  await expect(page.getByText("Nothing matches")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search pages/).fill("cash");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/company/trade/cash");
});

test("the phone menu is a drawer with the same grouped pages, and the current page is always shown", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await expect(page.getByRole("navigation", { name: "You are here" })).toContainText("Dashboard");
  await expect(page.getByRole("link", { name: "Data update" })).toBeHidden();
  await page.getByTestId("menu").click();
  const menu = page.getByRole("dialog");
  for (const g of ["Plan", "Operate", "Data"]) await expect(menu.getByText(g, { exact: true }).first()).toBeVisible();
  await expect(menu.getByRole("link", { name: "Data update" })).toBeVisible();
  await menu.getByRole("link", { name: "Trade" }).click();
  await page.waitForURL("**/company/trade");
  await expect(page.getByRole("navigation", { name: "You are here" }).getByRole("link", { name: "Trade" })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("the dashboard answers first: problems in red before watch items, with a next action", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, { "/factory/production": { day: TODAY, exists: true, output_kg: 700, wastage_pct: 20.85, high_wastage: true, threshold_pct: 15, source_tag: "simulated", recent_days: [] }, "/field/reports/attendance": report([{ assigned: 6, present: 0, late: 0 }]) });
  const panel = page.getByTestId("attention");
  await expect(panel).toContainText("2 things need your attention today");
  const items = panel.locator("li");
  await expect(items.first()).toContainText("Wastage was 20.9%, above the 15% limit");
  await expect(items.first().locator("[data-status=problem]")).toBeVisible();
  await expect(items.nth(1).locator("[data-status=watch]")).toContainText("Watch");
  await expect(page.getByTestId("kpis")).toContainText("Sales today");
  await expect(page.getByTestId("next-step")).toBeVisible(); // no sales yet: the upload step stays below the ERP answer
  const [attBox, nextBox] = await Promise.all([panel.boundingBox(), page.getByTestId("next-step").boundingBox()]);
  expect(attBox!.y).toBeLessThan(nextBox!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("a part that fails to load is said so, never shown as all clear", async ({ page }) => {
  await open(page, {}, ["/trade/reports/daily-trade"]);
  const panel = page.getByTestId("attention");
  await expect(panel).toContainText("Could not load trade");
  await expect(panel).not.toContainText("Nothing needs attention today");
  await expect(panel.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("the sales figure shows the period total, scrubs to one day under the pointer, and follows the 7D switch", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const day = (i: number) => new Date(Date.parse(TODAY) - (59 - i) * 86_400_000).toISOString().slice(0, 10);
  const rows = Array.from({ length: 60 }, (_, i) => ({ day: day(i), sales: 1000 + i, cash_in: 500, lifted: 1 }));
  await open(page, { "/trade/reports/daily-trade": report(rows) });
  const figure = page.getByTestId("velocity-figure");
  // NumberFlow draws digit reels, so its text is read from the accessibility tree: "৳ 3 1 , 3 3 5".
  const shows = (v: string) => expect(figure).toMatchAriaSnapshot(`- text: ${[...v].join(" ")}`);
  const sum = (a: number, b: number) => { let t = 0; for (let i = a; i <= b; i++) t += 1000 + i; return t.toLocaleString("en-IN"); };
  await shows(`৳${sum(30, 59)}`);
  const box = (await page.getByTestId("velocity-chart").boundingBox())!;
  await page.mouse.move(box.x + box.width - 12, box.y + box.height / 2);
  await shows("৳1,059");
  await expect(page.getByTestId("velocity-label")).toContainText(new Date(day(59) + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }));
  await page.mouse.move(box.x + box.width / 2, box.y - 100);
  await shows(`৳${sum(30, 59)}`);
  await page.getByRole("radio", { name: "7D" }).click();
  await shows(`৳${sum(53, 59)}`);
});

test("uploaded weekly sales show up to their last day, with the latest week and no made-up cash", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  const day = (i: number) => new Date(Date.parse("2026-01-11") - (59 - i) * 86_400_000).toISOString().slice(0, 10);
  const rows = Array.from({ length: 60 }, (_, i) => ({ day: day(i), sales: 100, source_tag: "estimated", spread: true }));
  await open(page, {
    "/company": { ...COMPANY, has_sales: true }, "/trade/reports/daily-trade": report([]),
    "/company/shop-sales": { last_day: "2026-01-11", rows, latest: { start: "2026-01-05", end: "2026-01-11", sales: 700, previous: 350, source_tag: "real" } },
  });
  await expect(page.getByTestId("velocity-figure")).toMatchAriaSnapshot("- text: ৳ 3 , 0 0 0");
  await expect(page.getByTestId("velocity-label")).toHaveText("30 days to 11 Jan");
  await expect(page.getByTestId("velocity-spread")).toContainText("spread evenly");
  const kpis = page.getByTestId("kpis");
  await expect(kpis).toContainText("Sales, week of 5 Jan");
  await expect(kpis).toContainText("100% more than the week before");
  await expect(kpis).toContainText("No payment in the cash book yet");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

const NET = { factory: { name: "Gazipur plant" }, depots: [{}, {}], dealers: [{}, {}, {}, {}, {}], shops: Array.from({ length: 40 }, () => ({})) };
const ALERTS = { unread: 0, items: [1, 2, 3, 4, 5].map((id) => ({ id, day: TODAY, ts: `${TODAY}T0${id}:00:00Z`, kind: "late_arrival", detail: {}, seen_at: null, source_tag: "simulated", sr: "Hasan", sr_phone: null, market: "Bazar", route: null })) };

test("the supply flow shows real counts, opens Dealers, and its packets pause off screen", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await open(page, { "/trade/supply-map": NET, "/alerts": ALERTS });
  await expect(page.getByTestId("supply-flow")).toHaveAttribute("aria-label", "Supply flow: 1 factory, 2 depots, 5 dealers, 40 shops");
  await expect(page.getByTestId("activity").getByText("Hasan arrived late at Bazar")).toHaveCount(5);
  await expect(page.getByTestId("border-beam")).toHaveCount(1);
  await page.getByTestId("supply-flow").scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => document.querySelector(".sg-packet")!.getAnimations()[0]?.playState)).toBe("running");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => document.querySelector(".sg-packet")!.getAnimations()[0]?.playState)).toBe("paused");
  await page.getByTestId("supply-flow").scrollIntoViewIfNeeded();
  await page.getByTestId("flow-dealers").click();
  await page.waitForURL("**/company/trade/dealers");
});

test("reduced motion: the packet and the beam stand still and stay visible", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, { "/trade/supply-map": NET, "/alerts": { unread: 1, items: [ALERTS.items[0]] } });
  await expect(page.locator(".sg-packet").first()).toBeAttached();
  expect(await page.evaluate(() => document.querySelector(".sg-packet")!.getAnimations().length)).toBe(0);
});
