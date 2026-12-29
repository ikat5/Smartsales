import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/lib/i18n";
import { openAs, openPublic } from "./fake-api";

// Shop owner flow (SHOP-001 to SHOP-009, ORD-001 to ORD-006). The API is faked in the browser: no login, no database.
test.use({ viewport: { width: 360, height: 740 }, permissions: ["geolocation"], geolocation: { latitude: 24.9, longitude: 91.87 } });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const FILE = { name: "front.png", mimeType: "image/png", buffer: PNG };
const JOIN = { company: "Test company", shop_types: ["grocery", "tea_stall"], max_photos: 4 };
const T = "2026-12-20T03:05:00Z";
const DETAILS = { shop_name: "Rahim Store", owner_name: "Rahim", phone: "+8801712345678", address: "12 Main Road", shop_type: "grocery", lon: 91.87, lat: 24.9, accuracy_m: 9, location_source: "gps" };
const MINE = { ...DETAILS, status: "pending", photos: [], due_day: null, dealer: "D1", area: "Ward 1", can_order: false, editable: true, timeline: [{ ts: T, kind: "submitted", reason: null }] };
const OPEN = { ...MINE, status: "approved", can_order: true, editable: false };
const PRODUCTS = [{ id: 1, name: "Soap", category: null, price: 10.5, mrp: 12, case_size: 12, source_tag: "real" }, { id: 2, name: "Cream", category: null, price: 20, mrp: null, case_size: null, source_tag: "real" }];
const ORDER = {
  id: 9, order_no: "261220-9", order_day: "2026-12-20", delivery_day: "2026-12-21", status: "cancelled", dealer: "D1", dealer_phone: null, own: true, total: 41, source_tag: "real",
  lines: [{ product_id: 1, name: "Soap", qty: 2, unit_price: 10.5, delivered_qty: null }, { product_id: 7, name: "Old soap", qty: 1, unit_price: 20, delivered_qty: null }],
  events: [{ ts: T, status: "requested", actor_role: "shop", reason: null }, { ts: T, status: "cancelled", actor_role: "dealer", reason: "Out of stock" }],
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
const english = (page: Page) => page.addInitScript(() => localStorage.setItem("ss_lang", "en"));

test("a shop signs up with its position and a photo", async ({ page }) => {
  await english(page);
  const sent: Record<string, unknown>[] = [];
  let photos = 0;
  await openPublic(page, "/signin");
  await page.route("**/api/**", (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api", ""), post = r.request().method() === "POST";
    if (p === "/shops/join" && post) { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: { access_token: "t", role: "shop" } }); }
    if (p === "/geo/place") return r.fulfill({ json: { known: true, area: "Ward 3", upazila: null, city: "Sylhet", district: "Sylhet", division: null, near: { name: "Zindabazar", kind: "bazar", m: 80 }, address: "Zindabazar, Ward 3, Sylhet" } });
    if (p === "/shops/me/photos" && post) { photos++; return r.fulfill({ status: 201, json: { id: "a", type: "image/jpeg" } }); }
    return r.fulfill({ json: p === "/shops/join" ? JOIN : p === "/auth/me" ? { user_id: "u", email: null, role: "shop", company_id: "c", company_slug: "c" } : p === "/shops/me" ? MINE : [] });
  });
  await page.getByRole("link", { name: /Join as a shop/ }).click();
  await page.getByTestId("join-send").click();
  await expect(page.getByText(en.needAll)).toBeVisible();
  await page.getByLabel(en.fShopName).fill("Rahim Store");
  await page.getByLabel(en.fOwner).fill("Rahim");
  await page.getByLabel(en.fMobile).fill("01712345678");
  await page.getByLabel(en.fType).selectOption("grocery");
  await page.getByLabel(en.fAddress).fill("12 Main Road");
  await page.getByLabel(en.fPassword).fill("a-long-password");
  await page.getByTestId("join-send").click();
  await expect(page.getByRole("alert").filter({ hasText: en.placeMissing })).toBeVisible();
  await page.route("https://photon.komoot.io/**", (r) => r.fulfill({ json: { features: [{ geometry: { coordinates: [91.868, 24.899] }, properties: { name: "Zindabazar", city: "Sylhet", countrycode: "BD" } }] } }));
  await page.getByTestId("place-search").fill("Zinda");
  await page.getByTestId("place-list").getByRole("button").first().click();
  await expect(page.getByTestId("place-point")).toContainText("24.89900");
  await page.getByTestId("place-cancel").click();
  await expect(page.getByTestId("place-state")).toHaveText(en.placeMissing);
  await page.getByTestId("use-gps").click();
  await expect(page.getByTestId("place-state")).toContainText("Location taken");
  await expect(page.getByTestId("place-area")).toContainText("Ward 3, Sylhet");
  await page.getByTestId("join-send").click();
  await expect(page.getByRole("alert").filter({ hasText: en.placeMissing })).toBeVisible(); // it counts after the confirmation only
  await page.getByTestId("place-ok").click();
  await expect(page.getByLabel(en.fAddress)).toHaveValue("12 Main Road"); // typed text stays
  await page.getByTestId("place-address").click();
  await expect(page.getByLabel(en.fAddress)).toHaveValue("Zindabazar, Ward 3, Sylhet");
  await page.getByTestId("photo-input").setInputFiles(FILE);
  await expect(page.getByTestId("photos").locator("img")).toHaveCount(1);
  await fits(page);
  await page.getByTestId("join-send").click();
  await expect(page.getByTestId("shop-status")).toHaveText(en.appPending);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ shop_name: "Rahim Store", lon: 91.87, lat: 24.9, location_source: "gps", device: false });
  expect(photos).toBe(1);
  await expect(page.getByTestId("qty-more")).toHaveCount(0); // nothing to order before approval
  await fits(page);
});

test("a rejected owner reads the reason, corrects and sends again", async ({ page }) => {
  await english(page);
  let mine: Record<string, unknown> = { ...MINE, status: "rejected", timeline: [...MINE.timeline, { ts: T, kind: "rejected", reason: "Wrong address" }] };
  let put: Record<string, unknown> | null = null;
  await openAs(page, "shop", "/shop", (u, r) => {
    const p = u.pathname.replace("/api", "");
    if (p === "/shops/join") return JOIN;
    if (p !== "/shops/me") return undefined;
    if (r.request().method() === "PUT") { put = r.request().postDataJSON(); mine = MINE; }
    return mine;
  });
  await expect(page.getByTestId("reject-reason")).toHaveText("Wrong address");
  await page.getByTestId("correct").click();
  await page.getByLabel(en.fAddress).fill("14 Main Road");
  await page.getByTestId("send-again").click();
  await expect(page.getByTestId("shop-status")).toHaveText(en.appPending);
  expect(put).toMatchObject({ address: "14 Main Road", lon: 91.87 });
});

test("an approved shop orders again at today's price, and a retry keeps the same key", async ({ page }) => {
  await english(page);
  const sent: { client_key: string; lines: unknown }[] = [];
  await openAs(page, "shop", "/shop/orders", (u, r) => {
    const p = u.pathname.replace("/api", "");
    if (p === "/shops/me") return OPEN;
    if (p === "/shops/me/products") return PRODUCTS;
    if (p === "/shops/me/orders" && r.request().method() === "POST") {
      sent.push(r.request().postDataJSON());
      return sent.length === 1 ? undefined : { ...ORDER, status: "requested" };
    }
    return p === "/shops/me/orders" ? [ORDER] : p === "/shops/me/orders/9/track" ? { order: ORDER, salesman: null, before: null, live: null, way: null, shop: null } : undefined;
  });
  await page.route("**/api/shops/me/orders", (r) => (r.request().method() === "POST" && !sent.length ? (sent.push(r.request().postDataJSON()), r.abort()) : r.fallback()));
  await expect(page.getByTestId("order-status")).toHaveText(en.statusCancelled);
  await page.getByTestId("shop-order").click();
  await expect(page.getByTestId("track-title")).toHaveText(en.statusCancelled);
  await page.getByText(en.appHistory).click();
  await expect(page.getByTestId("order-history")).toContainText("Out of stock");
  await fits(page);
  await page.getByRole("link", { name: en.again }).click();
  await expect(page.getByText("No longer sold, left out: Old soap")).toBeVisible();
  await expect(page.getByTestId("total")).toContainText("৳ 21");
  await page.getByTestId("send-order").click();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  await page.getByTestId("send-order").click();
  await expect(page.getByText(/Order 261220-9 is sent/)).toBeVisible();
  expect(sent[0]).toEqual(sent[1]);
  expect(sent[1].lines).toEqual([{ product_id: 1, qty: 2 }]);
});

test("the dealer sends a salesman, then approves with a route", async ({ page }) => {
  await english(page);
  const posts: [string, unknown][] = [];
  let status = "pending";
  const row = () => ({ ...DETAILS, id: 5, status, market_id: 1, market: "M1", dealer: "D1", salesman: null, salesman_id: null, due_day: null, area: "Ward 1", photos: [], created_at: T });
  await openAs(page, "dealer", "/dealer/shops", (u, r) => {
    const p = u.pathname.replace("/api", "");
    if (r.request().method() === "POST") {
      posts.push([p, r.request().postDataJSON()]);
      status = p.endsWith("assign") ? "visited" : "approved"; // the visit itself is in the salesman's test
      return row();
    }
    if (p === "/shops/applications") return [row()];
    if (p !== "/shops/applications/5") return undefined;
    return {
      ...row(), events: [{ ts: T, kind: "submitted", actor_role: "shop", reason: null }], salesmen: [{ id: 3, name: "Hasan" }], markets: [], routes: [{ id: 8, name: "R1", market: "M1", near: true }],
      visits: status === "visited" ? [{ id: 1, visited_at: T, distance_m: 12000, accuracy_m: 9, checklist: { shop_exists: true, owner_met: false }, note: "Shut on Friday", photos: [], salesman: "Hasan" }] : [],
      duplicates: status === "visited" ? [{ kind: "shop", id: 4, name: "Rahim Stores", owner_name: null, distance_m: 30, signs: ["near_similar_name"] }] : [],
    };
  });
  await page.getByTestId("request").click();
  await page.getByTestId("req-assign").click();
  await expect(page.getByTestId("visit")).toContainText("12000 m from the place");
  await expect(page.getByTestId("duplicates")).toContainText("close by, similar name");
  await expect(page.getByTestId("req-reject")).toBeDisabled(); // a reason first
  await page.getByTestId("req-reason").fill("Another owner, next door");
  await fits(page);
  await page.getByTestId("req-approve").click();
  await expect(page.getByTestId("request")).toContainText(en.appApproved); // it stays in the list of all shops
  await expect(page.getByTestId("req-approve")).toHaveCount(0);
  expect(posts).toEqual([
    ["/shops/applications/5/assign", { salesman_id: 3, due_day: null }],
    ["/shops/applications/5/decide", { decision: "approve", reason: "Another owner, next door", route_id: 8 }],
  ]);
});

test("the salesman answers every line, adds a photo and sends the visit", async ({ page }) => {
  await english(page);
  let body = "";
  await openAs(page, "sr", "/sr/verify", (u, r) => {
    const p = u.pathname.replace("/api", "");
    if (p === "/shops/tasks/5/visit") { body = r.request().postDataBuffer()?.toString("latin1") ?? ""; return { id: 1, distance_m: 3 }; }
    if (p === "/shops/tasks") return { checklist: ["shop_exists", "owner_met"], tasks: body ? [] : [{ ...DETAILS, id: 5, due_day: "2026-12-22", late: true, photos: [], area: "Ward 1", market: "M1" }] };
    return undefined;
  });
  await page.getByTestId("visit-start").click();
  await page.getByTestId("visit-send").click();
  await expect(page.getByText(en.verifyNeedChecks)).toBeVisible();
  await page.getByTestId("check-shop_exists").getByRole("radio", { name: en.answerYes }).click();
  await page.getByTestId("check-owner_met").getByRole("radio", { name: en.answerNo }).click();
  await page.getByTestId("visit-send").click();
  await expect(page.getByText(en.verifyNeedPhoto)).toBeVisible();
  await page.getByTestId("photo-input").setInputFiles(FILE);
  await fits(page);
  await page.getByTestId("visit-send").click();
  await expect(page.getByText(en.verifyEmpty)).toBeVisible();
  expect(body).toContain('"checklist":{"shop_exists":true,"owner_met":false}');
  expect(body).toContain("image/jpeg");
});

test("the dealer lowers a shop's order, and only with a reason", async ({ page }) => {
  await english(page);
  let sent: unknown = null;
  const order = {
    ...ORDER, status: "requested", dealer_id: 1, salesman_id: null, salesman_name: "Shop order", shop_id: 7, shop_name: "Rahim Store", shop_owner: null, shop_phone: null, route_id: 8, route_name: "R1", market_name: "M1",
    ordered_qty: 3, delivered_qty: 0, ordered_total_value: 41, delivered_total_value: 0, collected_amount: null, delivery: null, returns: [],
    lines: [{ product_id: 1, sku: "SOAP", product_name: "Soap", qty: 2, unit_price: 10.5, delivered_qty: null }],
  };
  await openAs(page, "dealer", "/signin", (u, r) => {
    const p = u.pathname.replace("/api", "");
    if (p === "/trade/dealer/orders/9/accept") { sent = r.request().postDataJSON(); return { ...order, status: "placed" }; }
    if (p === "/trade/dealer/orders") return { orders: [sent ? { ...order, status: "placed" } : order], return_reasons: [] };
    if (p === "/trade/dealers/1") return { id: 1, code: "D1", name: "D1", area: null, phone: null, address: null, markets: [] };
    if (p === "/trade/inbox") return { day: "2026-12-21", count: 0, total: 0, markets: [] };
    return undefined;
  });
  await page.addInitScript(() => localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "dealer", company_id: "c", company_slug: "c", dealer_id: 1 })));
  await page.goto("/dealer/orders");
  await page.getByTestId("order").click();
  await page.getByTestId("answer-change").click();
  await page.getByTestId("qty").fill("1");
  await page.getByTestId("answer-accept").click();
  await expect(page.getByText(en.ansNeedReason)).toBeVisible();
  await page.getByTestId("answer-reason").fill("One left");
  await page.getByTestId("answer-accept").click();
  await expect.poll(() => sent).not.toBeNull();
  expect(sent).toEqual({ lines: [{ product_id: 1, qty: 1 }], reason: "One left", later: false, limit_ok: false });
});
