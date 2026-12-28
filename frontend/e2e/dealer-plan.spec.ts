import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/lib/i18n";
import { openAs } from "./fake-api";

// The dealer's daily plan and the unpaid money. The API is faked in the browser: no login, no database.
test.use({ viewport: { width: 360, height: 740 }, permissions: ["geolocation"], geolocation: { latitude: 24.9, longitude: 91.87 } });
const shop = (id: number, name: string, more = {}) => ({ id, name, phone: "+8801712345678", market_id: 1, market: "Colony Bazar", owed: 0, promised_day: null, reasons: [], visited: false, ...more });
const day = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" });
const PLAN = () => ({
  day: day(0), status: "suggested", auto_at: null,
  markets: [{ id: 1, name: "Colony Bazar", closed_days: [4], haat_days: [], ready: true }, { id: 2, name: "River Bazar", closed_days: [], haat_days: [], ready: false }],
  salesmen: [{ id: 1, name: "Karim", checked_in: false, market_id: 1, shops: [shop(7, "Rahim Store", { owed: 500, promised_day: day(1), reasons: [{ code: "promise_today" }, { code: "goods_arrive" }] }), shop(8, "Second Store")] },
    { id: 2, name: "Jamal", checked_in: false, market_id: null, shops: [] }],
  rest: [shop(9, "Third Store")],
});
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
const english = (page: Page) => page.addInitScript(() => localStorage.setItem("ss_lang", "en"));

test("the dealer changes the suggestion and saves it", async ({ page }) => {
  await english(page);
  const sent: unknown[] = [];
  await openAs(page, "dealer", "/dealer/plan", (u, r) => {
    if (!u.pathname.endsWith("/trade/dealer/day-plan")) return undefined;
    if (r.request().method() === "PUT") { sent.push(r.request().postDataJSON()); return { ...PLAN(), status: "confirmed" }; }
    return { ...PLAN(), status: sent.length ? "confirmed" : "suggested" };
  });
  await expect(page.getByTestId("plan-status")).toContainText(en.planOpen);
  await expect(page.getByTestId("plan-save")).toHaveText(en.assignRoute);
  await expect(page.getByTestId("plan-of-1")).toContainText(en.whyPromiseToday);
  await page.getByText("Market of Karim", { exact: true }).first().click();
  await expect(page.getByText("River Bazar has no starting point yet")).toBeVisible();
  await page.getByTestId("stop-8").click();
  await page.getByTestId("off-8").click();
  await expect(page.getByTestId("plan-status")).toContainText(en.planChanged);
  await page.getByText(/^Shops on no list/).click();
  await page.getByTestId("add-9").click(); // goes to the salesman whose list is open
  await page.getByTestId("man-2").click();
  await page.getByTestId("add-8").click();
  await fits(page);
  await page.getByTestId("plan-save").click();
  await expect(page.getByTestId("plan-status")).toContainText(en.planConfirmed);
  expect(sent).toEqual([{ day: day(0), salesmen: [{ salesman_id: 1, market_id: 1, shop_ids: [7, 9] }, { salesman_id: 2, market_id: 1, shop_ids: [8] }] }]);
});

test("the dealer marks a haat day", async ({ page }) => {
  await english(page);
  let put: unknown = null;
  await openAs(page, "dealer", "/dealer/plan", (u, r) => {
    if (u.pathname.endsWith("/days")) { put = r.request().postDataJSON(); return put; }
    return u.pathname.endsWith("/day-plan") ? PLAN() : undefined;
  });
  await page.getByText(en.marketDays).click();
  const row = page.getByRole("group", { name: "Colony Bazar: Haat" });
  await row.getByRole("button", { name: "Wed" }).click();
  await expect.poll(() => put).toEqual({ closed_days: [4], haat_days: [2] });
  await fits(page);
});

test("the dues page takes a payment with a new day", async ({ page }) => {
  await english(page);
  const sent: Record<string, unknown>[] = [];
  await openAs(page, "dealer", "/dealer/dues", (u, r) => {
    if (u.pathname.endsWith("/payment")) { sent.push(r.request().postDataJSON()); return { owed: 300, promised_day: day(3) }; }
    if (u.pathname.endsWith("/dues")) return { total: 500, unknown: 2, shops: [{ id: 7, name: "Rahim Store", phone: "+8801712345678", owed: 500, promised_day: day(-1) }] };
    return u.pathname.endsWith("/day-plan") ? PLAN() : undefined;
  });
  await expect(page.getByText("For 2 deliveries")).toBeVisible();
  const row = page.getByTestId("due-row");
  await row.getByTestId("pay-open").click();
  await row.getByTestId("pay-paid").fill("900");
  await row.getByTestId("pay-save").click();
  await expect(row.getByText("The shop owes only ৳ 500")).toBeVisible();
  await row.getByTestId("pay-paid").fill("200");
  await row.getByTestId("pay-day").fill(day(3));
  await fits(page);
  await row.getByTestId("pay-save").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ paid: 200, due_added: 0, promised_day: day(3) });
  expect(String(sent[0].client_key).length).toBeGreaterThan(7);
});

test("the salesman sees why a shop is on the list and takes the money", async ({ page }) => {
  await english(page);
  const sent: string[] = [];
  await openAs(page, "sr", "/sr/shops", (u) => {
    if (u.pathname.endsWith("/payment")) { sent.push(u.pathname); return { owed: 0, promised_day: null }; }
    if (u.pathname.endsWith("/sr/today")) return { name: "Karim", market: "Colony Bazar", attendance: { status: "on_time", checked_in_at: `${day(0)}T03:00:00Z`, distance_m: 5 }, ended_at: null }; // no money before Start work
    if (u.pathname.endsWith("/route-map")) return { demo: false, market: null, shops: [], path: [] };
    if (!u.pathname.endsWith("/sr/routes")) return undefined;
    return { day: day(0), market: { id: 1, name: "Colony Bazar" }, routes: [{ id: 1, name: "R1", shops: [{ id: 7, name: "Rahim Store", owner_name: null, phone: null, seq: 1, visit_id: null, status: null, owed: 500, promised_day: day(0), reasons: [{ code: "promise_today" }] }] }] };
  });
  await expect(page.getByTestId("shop-row")).toContainText("collect ৳ 500");
  await page.getByTestId("open-shop").click();
  await expect(page.getByText(en.whyPromiseToday)).toBeVisible();
  await expect(page.getByTestId("pay-open")).toContainText("৳ 500");
  await page.getByTestId("pay-open").click();
  for (const k of ["5", "0", "0"]) await page.getByRole("button", { name: k, exact: true }).click();
  await fits(page);
  await page.getByTestId("pay-save").click();
  await expect.poll(() => sent).toEqual(["/api/field/sr/shops/7/payment"]);
});
