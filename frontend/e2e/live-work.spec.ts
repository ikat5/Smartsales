import { expect, test, type Page, type Route } from "@playwright/test";
import { en } from "../src/lib/i18n";

// Work that goes on: a sleeping server, an interrupted day, the moving marker, the dealer's live page. The API is faked in the browser.
const START = { lon: 91.87, lat: 24.9 };
test.use({ permissions: ["geolocation"], geolocation: { latitude: START.lat, longitude: START.lon, accuracy: 5 } });
const shop = (id: number, lat: number, result: string | null) => ({ id, name: `Shop ${id}`, lon: START.lon, lat, area: "Ward 3", visited: !!result, visited_at: result && "2027-03-03T04:00:00Z", result });
const DAY = { demo: false, market: { name: "Colony", ...START, fence: null }, shops: [shop(1, 24.901, "ordered"), shop(2, 24.902, "no_order"), shop(3, 24.91, null)],
  path: [{ ts: "2027-03-03T04:30:00Z", ...START }], plan_paths: [], visit_path: [] };
const TODAY = { name: "Kamal", market: "Colony", attendance: { status: "on_time", checked_in_at: "2027-03-03T03:00:00Z", distance_m: 5 }, ended_at: null };

async function as(page: Page, role: "sr" | "dealer", answer: (path: string, r: Route) => unknown) {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route("**/api/**", async (r) => {
    const got = await answer(new URL(r.request().url()).pathname.replace("/api", ""), r);
    if (got !== "handled") await r.fulfill({ json: got ?? [] });
  });
  await page.addInitScript((who) => {
    localStorage.setItem("ss_lang", "en");
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: who, company_id: "c", company_slug: "c", salesman_id: 1, dealer_id: 1 }));
  }, role);
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); } };

test("a server that wakes up: the page waits, says so, and shows the work without a tap", async ({ page }) => {
  let tries = 0;
  await as(page, "sr", async (p, r) => {
    if (p !== "/field/sr/today") return p === "/field/sr/route-map" ? DAY : undefined;
    if (++tries > 2) return TODAY;
    await r.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" });
    return "handled";
  });
  await page.goto("/sr/shops");
  await expect(page.getByTestId("waking")).toHaveText(en.waking);
  await expect(page.getByTestId("day-pill")).toBeVisible({ timeout: 12_000 });
  expect(tries).toBe(3);
});

test.describe("inside the Android app", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 15; wv) Chrome/140 Mobile SalesgateApp/1.3" });
  test("an interrupted day shows what is done and left, and starts nothing twice", async ({ page }) => {
    let checkIns = 0;
    await as(page, "sr", (p) => { if (p.endsWith("/check-in")) checkIns++; return p === "/field/sr/today" ? TODAY : p === "/field/sr/route-map" ? DAY : p === "/field/sr/directions" ? { km: 1, minutes: 3, kind: "road", path: [[START.lon, START.lat], [START.lon, 24.91]] } : undefined; });
    await page.goto("/sr/shops");
    await page.getByTestId("map-more").click();
    await expect(page.getByTestId("progress")).toHaveText("2 of 3 shops done (67%), 1 left.");
    await expect(page.getByTestId("interrupted")).toHaveCount(0);
    await page.goto("/sr?resumed=1");
    await expect(page.getByTestId("interrupted")).toContainText("2 of 3");
    await expect(page.getByTestId("interrupted")).toContainText("Next: Shop 3");
    await fits(page);
    await shot(page, "interrupted");
    await page.getByTestId("interrupted-go").click();
    await expect(page.getByTestId("interrupted")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("day-pill")).toContainText("2 of 3");
    await expect(page.getByTestId("interrupted")).toHaveCount(0);
    expect(checkIns).toBe(0);
  });
});

test("the marker moves along the road: the distance shrinks without a new question, and the map can be moved and followed again", async ({ page, context }) => {
  let asked = 0;
  await as(page, "sr", (p) => {
    if (p === "/field/sr/directions") { asked++; return { km: 1.1, minutes: 10, kind: "road", path: [[START.lon, START.lat], [START.lon, 24.905], [START.lon, 24.91]] }; }
    return p === "/field/sr/today" ? TODAY : p === "/field/sr/route-map" ? DAY : p === "/field/sr/ping" ? { interval_s: 60, stored: true, reason: null } : undefined;
  });
  await page.goto("/sr/shops");
  await expect(page.getByTestId("way-km")).toHaveText("1.1 km");
  await context.setGeolocation({ latitude: 24.905, longitude: START.lon, accuracy: 5 });
  await expect(page.getByTestId("way-km")).toHaveText("550 m");
  expect(asked).toBe(1);
  await page.getByTestId("way-me").click();
  await expect(page.getByTestId("way-me")).toHaveAccessibleName(en.wayMe);
  await page.getByTestId("map").scrollIntoViewIfNeeded();
  await page.waitForTimeout(600); // the map eases to the salesman
  const box = (await page.getByTestId("map").boundingBox())!;
  await page.mouse.move(box.x + 150, box.y + box.height - 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + box.height - 140, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId("way-me")).toHaveAccessibleName(en.wayResume);
  await page.getByTestId("map-more").click();
  await page.getByTestId("way-up").click();
  await page.getByTestId("map-more").click();
  await expect(page.getByTestId("way-up")).toHaveText(en.wayNorth);
  await page.getByTestId("way-route").click();
  await fits(page);
  await shot(page, "moving");
});

test("the dealer sees who works and who has no contact, opens the day and notes the reason", async ({ page }) => {
  const man = { id: 1, name: "Shafik", phone: "01700000001", market: "Colony", state: "online", checked_in_at: "2027-03-03T03:00:00Z", ended_at: null, last_at: "2027-03-03T05:58:00Z", ...START, accuracy: 8,
    heading: 90, speed: 1.2, source_tag: "real", seen_at: "2027-03-03T05:59:00Z", waiting: 0, refused: 0, shops: 3, done: 2, next_shop: "Shop 3" };
  const quiet = { ...man, id: 2, name: "Hasan", state: "no_contact", lat: 24.95, seen_at: "2027-03-03T05:32:00Z", last_at: "2027-03-03T05:30:00Z", waiting: 4 };
  const notes: unknown[] = [];
  await as(page, "dealer", (p, r) => {
    if (r.request().method() === "POST") { if (p.endsWith("/incident")) notes.push([p, r.request().postDataJSON()]); return { ok: true }; }
    return p === "/trade/dealer/live" ? { at: "2027-03-03T06:00:00Z", no_contact_min: 15, salesmen: [man, quiet, { ...man, id: 3, name: "Rana", state: "off", market: null, lon: null, lat: null, seen_at: null, last_at: null, shops: 0, done: 0 }] }
      : p === "/trade/dealer/live/2" ? { salesman: quiet, map: DAY } : p === "/trade/emergencies" ? { rows: [], open: 0, response_min: null, resolution_min: null } : undefined;
  });
  await page.goto("/dealer/live");
  await expect(page.getByTestId("live-man")).toHaveCount(3);
  await expect(page.getByTestId("live-state")).toHaveText([en.liveOnline, en.liveNoContact, en.liveOff]);
  await page.getByTestId("live-open").nth(1).click();
  const row = page.getByTestId("live-one");
  await expect(row).toContainText("has not synchronized for 28 minutes. It may be off or without internet");
  await expect(row).toContainText("4 items still wait");
  await expect(page.getByTestId("live-all")).toBeVisible();
  await row.getByTestId("incident-other").click();
  await expect(row.getByRole("alert")).toBeVisible();
  expect(notes).toEqual([]);
  await row.getByTestId("incident-phone").click();
  await expect.poll(() => notes).toEqual([["/trade/dealer/live/2/incident", { what: "phone", note: "" }]]);
  await fits(page);
  await shot(page, "dealer-live");
});
