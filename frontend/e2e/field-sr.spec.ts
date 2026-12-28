import { expect, test, type Page } from "@playwright/test";
import { bn } from "../src/lib/i18n";

// SR order flow (C3). The API is faked in the browser, so this needs no login and no database.
test.use({ permissions: ["geolocation"], geolocation: { latitude: 24.8949, longitude: 91.8687 } });
const PRODUCTS = [{ id: 1, name: "Biscuit", price: 10.5, case_size: 12 }, { id: 2, name: "Chips", price: 25, case_size: 24 }, { id: 3, name: "Juice", price: 8, case_size: 24 }];
const HERE = { lon: 91.8687, lat: 24.8949, accuracy: expect.any(Number), phone_at: expect.any(String), mocked: false }; // the proof at the end of a visit
const PLAN = {
  day: "2026-12-20",
  market: { id: 1, name: "Colony Bazar" },
  routes: [{
    id: 1, name: "R1",
    shops: [
      { id: 7, name: "Rahim Store", owner_name: "Rahim", seq: 1, visit_id: null, status: null },
      { id: 8, name: "Karim Store", owner_name: "Karim", seq: 2, visit_id: 12, status: "ordered" },
    ],
  }],
};

const DAYS = Array.from({ length: 28 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 23 + i)).toISOString().slice(0, 10), planned: 6, visited: i % 7, orders: i % 5, sold: i * 900, collected: i * 300 }));
const TODAY = { value: { name: null as string | null, market: "Colony Bazar", attendance: null as unknown } };

const shop = (id: number, name: string, lon: number) => ({ id, name, lon, lat: 24.9, area: "Ward 1", visited: false, visited_at: null as string | null });
const ROUTE = { demo: false, market: { name: "Colony Bazar", fence: null }, shops: [shop(7, "Rahim Store", 91.87), shop(8, "Karim Store", 91.88)], path: [] };

async function openAs(page: Page, path: string, ended: unknown[] = [], permission = "granted") {
  TODAY.value = { name: null, market: "Colony Bazar", attendance: null };
  await page.route("**/api/**", async (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api", "");
    if (p === "/field/sr/routes") return r.fulfill({ json: PLAN });
    if (p === "/field/sr/shops") return r.fulfill({ json: [{ id: 7, name: "Rahim Store", owner_name: "Rahim", phone: "01711000001", closed: false, market: "Colony", owed: 500, credit_limit: null }] });
    if (p === "/field/sr/history") return r.fulfill({ json: { days: DAYS.slice(-Number(new URL(r.request().url()).searchParams.get("days"))) } });
    if (p.startsWith("/field/sr/history/")) return r.fulfill({ json: { day: p.slice(-10), visits: [{ id: 1, shop_id: 7, shop: "Rahim Store", at: "2026-12-20T03:05:00Z", left_at: null, productive: false, outcome: "no_need" }], orders: [], missed: [{ id: 8, name: "Karim Store", reason: null }] } });
    if (p === "/field/sr/products") return r.fulfill({ json: PRODUCTS });
    if (p === "/field/sr/route-map") return r.fulfill({ json: ROUTE });
    if (p === "/field/sr/today") return r.fulfill({ json: TODAY.value });
    if (p === "/field/sr/directions") return r.fulfill({ json: { km: 1.2, minutes: 3, kind: "road", path: [[91.8687, 24.8949], [91.87, 24.9]] } });
    if (p === "/field/sr/check-in") {
      TODAY.value = { ...TODAY.value, attendance: { status: "on_time", checked_in_at: "2026-12-20T03:05:00Z", distance_m: 20 } };
      return r.fulfill({ json: { result: "on_time", status: "on_time", market: "Colony Bazar", radius_m: 100, work_start: "09:00", distance_m: 20, checked_in_at: "2026-12-20T03:05:00Z" } });
    }
    if (p === "/field/sr/visits") return r.fulfill({ json: { id: 5 } });
    if (p === "/field/sr/visits/5/end") {
      ended.push(r.request().postDataJSON());
      return r.fulfill({ json: { visit_id: 5, minutes: 12, failed: 1, failed_today: 1, order: { id: 9, order_no: "261220-9", status: "requested", delivery_day: "2026-12-21", total: 153, lines: 2 } } });
    }
    return r.fulfill({ json: [] });
  });
  await page.addInitScript((perm) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "sr", company_id: "c", company_slug: "c", salesman_id: 1 }));
    // the SR page is locked until location is allowed
    Object.defineProperty(navigator, "permissions", { value: { query: async () => ({ state: perm, addEventListener() {}, removeEventListener() {} }) } });
  }, permission);
  await page.goto(path);
}

test("SR lists shops in route order and submits an order with one refused line", async ({ page }) => {
  const ended: unknown[] = [];
  await page.setViewportSize({ width: 360, height: 740 });
  await openAs(page, "/sr/shops", ended);
  await expect(page.getByTestId("shop-row")).toHaveText([/Rahim Store/]); // the visited one waits under "done"
  await page.getByTestId("show-done").click();
  await expect(page.getByTestId("shop-row")).toHaveCount(2);
  await page.goto("/sr/shops/order?visit=5&shop=7");
  const rows = page.getByTestId("product-row");
  for (const i of [0, 1, 2]) await rows.nth(i).getByTestId("qty-more").click(); // the box to type in comes with the first piece
  await rows.nth(0).getByTestId("qty").fill("10");
  await rows.nth(1).getByTestId("qty").fill("4");
  await rows.nth(2).getByTestId("qty").fill("6");
  await expect(page.getByTestId("total")).toContainText("২৫৩"); // Bangla is the default: Bengali digits
  await page.getByTestId("submit-order").click();
  await page.getByText(bn.otherEnds).click();
  await page.getByRole("switch", { name: /Chips/ }).click();
  await expect(page.getByTestId("review-total")).toContainText("১৫৩"); // the refused line does not count
  await expect(page.getByTestId("review-lines")).toContainText("Chips"); // the review step sends nothing yet
  expect(ended).toEqual([]);
  await page.getByTestId("confirm-order").click();
  await expect(page.getByText(bn.orderSent)).toBeVisible(); // Sonner confirmation toast in Bangla
  await expect(page.getByText("261220-9")).toBeVisible();
  expect(ended).toEqual([{ lines: [{ product_id: 1, qty: 10, refused: false }, { product_id: 2, qty: 4, refused: true }, { product_id: 3, qty: 6, refused: false }], cancel: false, confirmed_how: "verbal", here: HERE }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("submitting with nothing entered asks for a quantity and sends nothing", async ({ page }) => {
  const ended: unknown[] = [];
  await openAs(page, "/sr/shops/order?visit=5&shop=7", ended);
  await page.getByTestId("submit-order").click();
  await expect(page.getByRole("alert").filter({ hasText: "অর্ডার" })).toBeVisible();
  expect(ended).toEqual([]);
});

test("check in, open a shop, set two quantities, review and send: 7 taps at 360 px", async ({ page }) => {
  const ended: unknown[] = [];
  let taps = 0;
  const tap = async (l: ReturnType<Page["locator"]>) => { taps++; await l.click(); };
  await page.setViewportSize({ width: 360, height: 740 });
  await openAs(page, "/sr/shops", ended);
  await tap(page.getByTestId("check-in"));
  await expect(page.getByTestId("check-in-reply")).toContainText("সময়মতো");
  await tap(page.getByTestId("go-shop"));
  await tap(page.getByTestId("start-visit"));
  await page.waitForURL("**/sr/shops/order**");
  await tap(page.getByTestId("qty-more").nth(0));
  await tap(page.getByTestId("qty-more").nth(1));
  await tap(page.getByTestId("submit-order"));
  await tap(page.getByTestId("confirm-order"));
  await expect(page.getByText(bn.orderSent)).toBeVisible();
  await expect(page.getByText("261220-9")).toBeVisible();
  expect(taps).toBe(7); // check in, go to shop, start visit, two quantities, review, send
  expect(ended).toEqual([{ lines: [{ product_id: 1, qty: 1, refused: false }, { product_id: 2, qty: 1, refused: false }], cancel: false, confirmed_how: "verbal", here: HERE }]);
});

test("every button, link and field is at least 48 px and every text at least 13 px, in both languages", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const lang of ["bn", "en"]) {
    await page.addInitScript((l) => localStorage.setItem("ss_lang", l), lang);
    for (const path of ["/sr", "/sr/history", "/sr/new-order", "/sr/new-order?shop=7", "/sr/shops", "/sr/shops/visit?shop=7", "/sr/shops/order?visit=5&shop=7", "/sr/collect?shop=7", "/sr/orders", "/sr/me"]) {
      await openAs(page, path);
      if (path.includes("/shops/order")) {
        await page.getByTestId("qty-more").first().click(); // shows the box to type in
        const bar = await page.getByTestId("bottom-bar").boundingBox();
        expect(bar && bar.y).toBeGreaterThan(370); // sticky bottom bar in thumb zone
      } else if (path === "/sr/shops") {
        const bar = await page.getByTestId("check-in").boundingBox();
        expect(bar && bar.y).toBeGreaterThan(370); // main check-in action in thumb zone
      }
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const small = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>("main button, main a, main input:not([type=checkbox], [type=file]), main label:has(input[type=file]), main select, main summary, header button, header a, nav a, nav button, [data-slot=drawer-popup] button")) {
          const r = el.getBoundingClientRect();
          if (el.closest(".maplibregl-ctrl-attrib")) continue; // the map maker's own notice; it shows only once the map has loaded
          if (r.width && (r.height < 47.5 || r.width < 47.5)) out.push(`${el.tagName} ${el.textContent?.trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const el = n.parentElement!;
          if (!n.textContent?.trim() || ["SCRIPT", "STYLE", "NEXT-ROUTE-ANNOUNCER"].includes(el.tagName) || el.closest("[hidden], .sr-only, nextjs-portal, .maplibregl-ctrl-attrib")) continue;
          if (parseFloat(getComputedStyle(el).fontSize) < 12.99 && el.getBoundingClientRect().width) out.push(`text ${n.textContent.trim().slice(0, 20)} ${getComputedStyle(el).fontSize}`);
        }
        return out;
      });
      expect(small, `${lang} ${path}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
  }
});

test("review drawer keeps 48 px targets and closes on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openAs(page, "/sr/shops/order?visit=5&shop=7");
  await page.getByTestId("qty-more").first().click();
  await page.getByTestId("submit-order").click();
  await expect(page.getByTestId("review-lines")).toBeVisible();
  for (const id of ["confirm-order", "review-back"]) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box && box.height).toBeGreaterThanOrEqual(47.5);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("review-lines")).toHaveCount(0);
});

test("location denied: the gate shows the steps for Android and iPhone and blocks the page", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openAs(page, "/sr/shops", [], "denied");
  await expect(page.getByTestId("location-gate")).toContainText(bn.locAndroid1);
  await expect(page.getByTestId("location-gate")).toContainText(bn.locIphone1);
  await expect(page.getByTestId("check-in")).toHaveCount(0);
  await expect(page.getByTestId("location-allow")).toBeVisible();
});

test("tap mode: a tap on a shop sends it to the server, and the route shows it as visited", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const d = { ...structuredClone(ROUTE), demo: true, path: [] as object[] };
  const sent: unknown[] = [];
  let gps = 0;
  await openAs(page, "/signin");
  await page.route("**/api/field/sr/route-map", (r) => r.fulfill({ json: d }));
  await page.route("**/api/field/sr/ping", (r) => { gps++; return r.fulfill({ json: {} }); });
  await page.route("**/api/field/sr/demo/step", (r) => {
    const body = r.request().postDataJSON();
    sent.push(body);
    const s = d.shops.find((x) => x.id === body.shop_id)!;
    s.visited = true;
    s.visited_at = new Date().toISOString();
    d.path.push({ ts: new Date().toISOString(), lon: s.lon, lat: s.lat });
    TODAY.value = { ...TODAY.value, attendance: { status: "on_time", checked_in_at: "2026-12-20T03:05:00Z", distance_m: 0 } };
    return r.fulfill({ json: { lon: s.lon, lat: s.lat, visit_id: 5 } });
  });
  await page.goto("/sr/shops");
  await expect(page.getByText(bn.demoHelp)).toBeVisible();
  await expect(page.getByTestId("check-in")).toHaveCount(0); // the first click checks in
  await page.getByTestId("map-more").click();
  await page.getByRole("button", { name: /Karim Store.*Ward 1/ }).click();
  await expect(page.getByTestId("route-shops").getByText(bn.keyVisited)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.getByTestId("demo-next").click(); // the first shop without a visit
  await page.getByTestId("map-more").click();
  await expect(page.getByTestId("route-shops").getByText(bn.keyVisited)).toHaveCount(2);
  expect(sent).toEqual([{ shop_id: 8 }, { shop_id: 7 }]);
  expect(gps).toBe(0); // the real position must not mix with the clicks
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
});

test("wide screen: the SR pages are listed on the left and the header names the page; phones keep the tabs", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAs(page, "/sr/shops");
  const side = page.getByTestId("role-sidenav");
  await expect(side.getByRole("link", { name: bn.homeTab })).toBeVisible();
  await expect(side.getByRole("link", { name: bn.dailyWork, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("role-page-title")).toHaveText(bn.dailyWork);
  await side.getByRole("link", { name: bn.homeTab }).click();
  await expect(page.getByTestId("role-page-title")).toHaveText(bn.homeTab);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(side).toBeHidden();
  await expect(page.getByRole("navigation", { name: bn.tabs })).toBeVisible();
});

test.describe("inside the Android app", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 15; wv) Chrome/140 Mobile SalesgateApp/1.0" });
  test("the app checks in and tracks, so the page does neither; a market without shops still has its map", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    let gps = 0;
    await openAs(page, "/signin");
    await page.route("**/api/field/sr/ping", (r) => { gps++; return r.fulfill({ json: {} }); });
    await page.route("**/api/field/sr/route-map", (r) => r.fulfill({ json: { demo: true, market: { name: "Panshi", lon: 91.87, lat: 24.9, fence: null }, shops: [], path: [{ ts: "2026-12-20T03:05:00Z", lon: 91.87, lat: 24.9 }, { ts: "2026-12-20T03:06:00Z", lon: 91.871, lat: 24.9 }] } }));
    await page.goto("/sr/shops");
    await expect(page.getByText(bn.nextStartWork.replace("{market}", "Colony Bazar"))).toBeVisible();
    await expect(page.getByTestId("map")).toBeVisible();
    await expect(page.getByTestId("check-in")).toHaveCount(0);
    await expect(page.getByText(bn.demoHelp)).toHaveCount(0); // tap mode would mix made-up points with the real ones
    TODAY.value = { ...TODAY.value, attendance: { status: "on_time", checked_in_at: "2026-12-20T03:05:00Z", distance_m: 20 }, ended_at: "2026-12-20T11:00:00Z" } as typeof TODAY.value;
    await page.reload();
    await expect(page.getByTestId("work-ended")).toBeVisible();
    expect(gps).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});

for (const ua of ["browser", "Android app"]) test.describe(`far from the market, in the ${ua}`, () => {
  test.use({ geolocation: { latitude: 25.931, longitude: 88.856 }, ...(ua === "browser" ? {} : { userAgent: "Mozilla/5.0 (Linux; Android 15; wv) Chrome/140 Mobile SalesgateApp/1.0" }) });
  test("before work the map shows the SR, the road way and the distance; it follows the SR and a picked shop", async ({ page, context }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const asked: { lon: number; lat: number; shop_id: number | null }[] = [];
    await openAs(page, "/signin");
    await page.addInitScript(() => localStorage.setItem("ss_lang", "en"));
    await page.route("**/api/field/sr/route-map", (r) => r.fulfill({ json: { ...ROUTE, demo: true, market: { name: "Panshi", lon: 88.87, lat: 25.94, fence: null }, shops: [{ ...shop(7, "Rahim Store", 88.875), lat: 25.945 }] } }));
    await page.route("**/api/field/sr/directions", (r) => {
      const b = r.request().postDataJSON();
      asked.push(b);
      return r.fulfill({ json: b.shop_id ? { km: 0.85, minutes: 2, kind: "road", path: [[b.lon, b.lat], [88.875, 25.945]] } : { km: 3.08, minutes: 4, kind: "road", path: [[b.lon, b.lat], [88.86, 25.938], [88.87, 25.94]] } });
    });
    await page.goto("/sr/shops");
    await expect(page.getByTestId("way")).toContainText("Panshi");
    await expect(page.getByTestId("way-km")).toHaveText("3.1 km");
    expect(asked[0]).toEqual({ lon: 88.856, lat: 25.931, shop_id: null });
    await expect(page.getByTestId("way-me")).toBeVisible();
    if (process.env.SHOT) { await page.waitForTimeout(2500); await page.screenshot({ path: `${process.env.SHOT}-${ua.replace(" ", "")}.png`, fullPage: true }); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (ua === "browser") return; // there tap mode is on: a tap on a shop moves the SR instead
    await page.getByTestId("map-more").click();
    await page.getByRole("button", { name: /Rahim Store/ }).click();
    await expect(page.getByTestId("way-km")).toHaveText("850 m");
    await context.setGeolocation({ latitude: 25.935, longitude: 88.86 });
    await expect.poll(() => asked.at(-1)?.lat, { timeout: 30_000 }).toBe(25.935);
    expect(asked.at(-1)!.shop_id).toBe(7);
  });
});
