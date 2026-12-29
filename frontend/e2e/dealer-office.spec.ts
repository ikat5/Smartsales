import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/lib/i18n";
import { openAs } from "./fake-api";

// The dealer assigns the route and watches the team; the salesman starts at the office and sees old work in colours. The API is faked in the browser.
test.use({ viewport: { width: 360, height: 780 }, permissions: ["geolocation"], geolocation: { latitude: 24.9, longitude: 91.87 } });
const day = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
const english = (page: Page) => page.addInitScript(() => localStorage.setItem("ss_lang", "en"));
type Answer = Parameters<typeof openAs>[3];
const asDealer = async (page: Page, to: string, answer: Answer) => {
  await openAs(page, "dealer", to, answer);
  await page.addInitScript(() => localStorage.setItem("ss_me", JSON.stringify({ ...JSON.parse(localStorage.getItem("ss_me")!), dealer_id: 1 })));
  await page.reload();
};
const today = (more: object) => ({ day: day(0), orders: { waiting: 0, late: 0, today: 0 }, salesmen: [{ id: 1, name: "Karim", market: null, checked_in_at: null, ended: false, shops: 0, visited: 0 }], problems: [], money: { owed: 0, due: 0, due_shops: 0 },
  stock: { tracked: false, low: [] }, returns: 0, closings: 0, new_shops: 0, plan_saved: false, plan_auto_at: null, assigned_today: false, office: true, ...more });
const shop = (id: number) => ({ id, name: `Shop ${id}`, phone: null, market_id: 1, market: "Colony", owed: 0, promised_day: null, reasons: [], visited: false });
const man = (more: object) => ({ id: 1, name: "Karim", phone: "+8801711000001", market: "Colony", state: "online", checked_in_at: `${day(0)}T03:05:00Z`, ended_at: null, last_at: `${day(0)}T04:00:00Z`, lon: 91.871, lat: 24.901, accuracy: 9, heading: null, speed: null,
  source_tag: "real", seen_at: `${day(0)}T04:00:00Z`, waiting: 0, refused: 0, shops: 2, done: 1, next_shop: "Shop 8", ...more });

test("one tap on the first page assigns the suggested route, and the dealer can change it", async ({ page }) => {
  await english(page);
  const sent: unknown[] = [];
  await asDealer(page, "/dealer", (u, r) => {
    if (u.pathname.endsWith("/dealer/today")) return today({ assigned_today: sent.length > 0 });
    if (!u.pathname.endsWith("/dealer/day-plan")) return undefined;
    if (r.request().method() === "PUT") sent.push(r.request().postDataJSON());
    return { day: u.searchParams.get("day") ?? day(0), status: sent.length ? "confirmed" : "suggested", auto_at: null, markets: [{ id: 1, name: "Colony", closed_days: [], haat_days: [], ready: true }], rest: [shop(9)],
      salesmen: [{ id: 1, name: "Karim", checked_in: false, market_id: 1, shops: [shop(7), shop(8)] }] };
  });
  await expect(page.getByTestId("assign-box")).toContainText(en.assignedNo);
  await fits(page);
  await page.getByTestId("assign-now").click();
  await expect(page).toHaveURL(/\/dealer\/plan$/);
  expect(sent).toEqual([{ day: day(0), salesmen: [{ salesman_id: 1, market_id: 1, shop_ids: [7, 8] }] }]);
  await expect(page.getByTestId("plan-status")).toContainText(en.planConfirmed);
  await page.getByText(/^Shops on no list/).click();
  await page.getByTestId("add-9").click();
  await expect(page.getByTestId("plan-save")).toHaveText(en.saveRoute);
  await expect(page.getByTestId("plan-save")).toBeEnabled();
  await fits(page);
});

test("a dealer without an office is asked for it, and saves the place", async ({ page }) => {
  await english(page);
  let put: unknown = null;
  await asDealer(page, "/dealer", (u, r) => {
    if (u.pathname.endsWith("/dealer/today")) return today({ office: false });
    if (u.pathname.endsWith("/dealer/office")) { put = r.request().postDataJSON(); return put; }
    return u.pathname.endsWith("/dealer/live") ? { at: `${day(0)}T04:00:00Z`, no_contact_min: 15, office: null, salesmen: [] } : undefined;
  });
  await page.getByTestId("set-office").getByRole("link").click();
  await expect(page).toHaveURL(/\/dealer\/office$/);
  await expect(page.getByTestId("office-save")).toBeDisabled();
  await fits(page);
  await page.getByTestId("use-gps").click();
  await page.getByTestId("place-ok").click();
  await expect(page.getByTestId("office-save")).toBeEnabled();
  await page.getByTestId("office-save").click();
  await expect.poll(() => put).toMatchObject({ lon: expect.any(Number), lat: expect.any(Number) });
});

test("the team page shows the state of a salesman and three ways to talk", async ({ page }) => {
  await english(page);
  let who = man({});
  await asDealer(page, "/dealer/live", (u) => {
    const live = { at: `${day(0)}T04:01:00Z`, no_contact_min: 15, office: { name: "Office", lon: 91.87, lat: 24.9 }, salesmen: [who] };
    if (u.pathname.endsWith("/dealer/live")) return live;
    return u.pathname.endsWith("/dealer/live/1") ? { salesman: who, map: { demo: false, market: null, shops: [], path: [] } } : undefined;
  });
  await expect(page.getByTestId("live-man")).toContainText("Online");
  await page.getByTestId("live-open").click();
  const talk = page.getByTestId("live-talk").getByRole("link");
  await expect(talk).toHaveCount(3);
  expect(await talk.evaluateAll((a) => a.map((x) => x.getAttribute("href")))).toEqual(["tel:+8801711000001", "https://wa.me/8801711000001", "sms:+8801711000001"]);
  await fits(page);
  who = man({ state: "not_started", lon: null, lat: null, checked_in_at: null });
  await page.reload();
  await page.getByTestId("live-open").click();
  await expect(page.getByTestId("live-one")).toContainText("as soon as Karim taps Start work at your office");
});

test("the dealer reads who started when and who left the market", async ({ page }) => {
  await english(page);
  await asDealer(page, "/dealer/attendance", () => undefined);
  await expect(page.getByTestId("att-day")).toContainText("Late");
  await expect(page.getByTestId("att-out")).toContainText("Left the market at 12:00 PM");
  await fits(page);
});

test("old money and late deliveries have their own colours, any shop can come first, and work starts at the office", async ({ page }) => {
  await english(page);
  const order = (id: number, d: string) => ({ id, order_no: `n-${id}`, status: "placed", rest_open: false, channel: id === 1 ? "shop_app" : "salesman", delivery_day: d, total: 100, items: [{ name: "Soap", qty: 1 }] });
  const stops = [{ id: 7, seq: 1, orders: [order(1, day(-2))], owed: 500, missed_days: 1, moved_from: day(-1) }, { id: 8, seq: 2, orders: [order(2, day(0))], owed: 0 }].map((s) => ({ name: `Shop ${s.id}`, owner_name: null, phone: null, visit_id: null, status: null, ...s }));
  const place = (id: number) => ({ id, name: `Shop ${id}`, lon: 91.87 + id / 1000, lat: 24.9, area: null, visited: false, visited_at: null });
  const start = { name: "Rahman Traders", lon: 91.87, lat: 24.9 };
  await openAs(page, "sr", "/sr/shops", (u) => {
    if (u.pathname.endsWith("/sr/today")) return { name: "Karim", market: "Colony", start: start.name, attendance: null, ended_at: null };
    if (u.pathname.endsWith("/sr/route-map")) return { demo: false, market: { name: "Colony", fence: null }, start, shops: [place(7), place(8)], path: [] };
    if (u.pathname.endsWith("/sr/directions")) return { km: 1, minutes: 3, kind: "road", path: [[91.87, 24.9], [91.88, 24.9]] };
    if (u.pathname.endsWith("/sr/day-orders")) return stops.flatMap((s, i) => s.orders.map((o) => ({ ...o, shop_id: s.id, shop: s.name, market: "Colony", mine: i === 1, order_day: day(-3), lines: [], delivered_total: 0, pending_qty: 1, pending_total_value: 100, cancelled_qty: 0, cancelled_total_value: 0 })));
    return u.pathname.endsWith("/sr/routes") ? { market: { id: 1, name: "Colony" }, routes: [{ id: 1, name: "R", shops: stops }] } : undefined;
  });
  await expect(page.getByTestId("way")).toContainText("Rahman Traders");
  await expect(page.getByText(en.goStart.replace("{market}", "Rahman Traders"))).toBeVisible();
  await expect(page.getByTestId("end-work")).toHaveCount(0);
  const color = (id: string) => page.getByTestId(id).evaluate((e) => getComputedStyle(e).backgroundColor);
  const seen = await Promise.all(["tag-due", "tag-late", "tag-today", "moved"].map(color));
  expect(new Set(seen).size).toBe(4);
  await expect(page.getByTestId("old-work")).toContainText("1 shop");
  await expect(page.getByText(en.orderFree)).toBeVisible();
  await page.getByTestId("go-first").last().click();
  await expect(page.getByTestId("way")).toContainText("Shop 8");
  await fits(page);
  await page.goto("/sr/orders");
  await expect(page.getByTestId("sr-order")).toHaveText([/The shop ordered it in the app/, /You wrote it/]);
});
