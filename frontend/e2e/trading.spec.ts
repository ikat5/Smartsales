import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/lib/i18n";
import { openAs } from "./fake-api";

// News, invoices, messages about money, goods received, reports, prices. The API is faked in the browser: no login, no database.
test.use({ viewport: { width: 360, height: 740 }, permissions: ["geolocation"], geolocation: { latitude: 24.9, longitude: 91.87 } });
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem("ss_lang", "en")));
const T = "2026-12-20T03:05:00Z", PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const day = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
const path = (u: URL) => u.pathname.replace("/api", "");

test("the bell shows news and marks it as read", async ({ page }) => {
  let seen: unknown = null;
  await openAs(page, "shop", "/shop", (u, r) => {
    if (path(u) === "/news/seen") { seen = r.request().postDataJSON(); return { ok: true }; }
    return path(u) === "/news" ? { unread: seen ? 0 : 1, items: [{ at: T, kind: "order_placed", subject: "261220-9", note: null, unread: !seen }] } : undefined;
  });
  await expect(page.getByTestId("news-count")).toHaveText("1");
  await page.getByTestId("news-bell").click();
  await expect(page.getByTestId("news")).toContainText(en.nw_order_placed);
  await fits(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("news-count")).toBeHidden();
  expect(seen).toEqual({ up_to: T });
});

test("a shop reports a payment, contradicts an entry and reads its invoice", async ({ page }) => {
  const sent: [string, Record<string, unknown>][] = [];
  await openAs(page, "shop", "/shop/account", (u, r) => {
    const p = path(u);
    if (r.request().method() === "POST") { sent.push([p, r.request().postDataJSON()]); return { id: 1 }; }
    if (p === "/shops/me/account") return { owed: 300, promised_day: null, unknown: 0, credit_limit: 500, entries: [{ kind: "delivery", id: 9, at: T, day: "2026-12-20", amount: 300, paid: 0, method: null, order_no: "261220-9", note: null, salesman: null, reversed: false, balance: 300, open: 300, source_tag: "simulated" }] };
    if (p === "/shops/me/messages") return sent.length ? [{ id: 1, kind: "payment", at: T, shop: "Rahim Store", amount: 100, method: "bkash", reference: "TX1", note: null, status: "refused", answer: "Not in my bKash", order_no: null }] : [];
    return undefined;
  });
  await expect(page.getByTestId("entry-open")).toContainText("300");
  await page.getByText(en.msgPay).click();
  await page.getByTestId("paid-amount").fill("100");
  await page.getByTestId("paid-send").click();
  await expect(page.getByText(en.msgNeedRef)).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByTestId("paid-ref").fill("TX1");
  await page.getByTestId("paid-send").click();
  await expect(page.getByTestId("message")).toContainText("Not in my bKash");
  await page.getByTestId("wrong").click();
  await page.getByTestId("wrong-note").fill("Only one box came");
  await fits(page);
  await page.getByTestId("wrong-send").click();
  await expect(page.getByTestId("wrong")).toBeVisible();
  expect(sent[0]).toMatchObject(["/shops/me/payments", { amount: 100, method: "bkash", reference: "TX1" }]);
  expect(sent[1]).toEqual(["/shops/me/disputes", { entry_kind: "order", entry_id: 9, note: "Only one box came" }]);
  await page.goto("/shop/invoice?order=9");
  await expect(page.getByTestId("invoice")).toContainText("261220-9/1");
  await expect(page.getByTestId("invoice-total")).toContainText("21");
  await fits(page);
});

test("a shop sees a suggestion, the stock and its limit while it orders", async ({ page }) => {
  await openAs(page, "shop", "/shop/buy", (u) => {
    const p = path(u);
    if (p === "/shops/me/products") return [{ id: 1, name: "Soap", category: null, price: 10, mrp: null, case_size: null, source_tag: "simulated", in_stock: false }];
    if (p === "/shops/me/refill") return { needed: 3, products: [{ product_id: 1, name: "Soap", qty: 12, times: 4, gap_days: 7, since_days: 8, state: "due" }, { product_id: 2, name: "Tea", qty: 1, times: 4, gap_days: 7, since_days: 1, state: "later" }] };
    if (p === "/shops/me/account") return { owed: 40, promised_day: null, unknown: 0, credit_limit: 100, entries: [] };
    return undefined;
  });
  await expect(page.getByTestId("in-stock")).toHaveText(en.notInStock);
  await expect(page.getByTestId("refill")).toHaveCount(1);
  await expect(page.getByTestId("refill")).toContainText("Usually every 7 days; the last time 8 days ago (4 deliveries)");
  await page.getByTestId("refill-add").click();
  await expect(page.getByTestId("qty")).toHaveValue("12");
  await fits(page);
  await page.getByTestId("review-order").click();
  await expect(page.getByTestId("limit-over")).toContainText("৳60");
});

test("the dealer answers a payment and a complaint", async ({ page }) => {
  const sent: unknown[] = [];
  const base = { at: T, shop_id: 7, shop: "Rahim Store", phone: null, reference: null, note: null, status: "open", answer: null, method: null, amount: null, entry_kind: null, entry_id: null, order_no: null, entry_day: null, entry_paid: null, entry_due: null };
  await openAs(page, "dealer", "/dealer/messages", (u, r) => {
    if (r.request().method() === "POST") { sent.push(r.request().postDataJSON()); return { ok: true }; }
    if (path(u) !== "/trade/dealer/messages") return undefined;
    return [{ ...base, id: 1, kind: "payment", amount: 100, method: "bkash", reference: "TX1", status: sent.length > 0 ? "refused" : "open" }, { ...base, id: 2, kind: "dispute", entry_kind: "order", entry_id: 9, order_no: "261220-9", note: "Only one box came", status: sent.length > 1 ? "accepted" : "open" }];
  });
  await page.getByTestId("answer-no").first().click();
  await expect(page.getByText(en.msgNeedAnswer)).toBeVisible();
  await page.getByTestId("answer-text").first().fill("Not in my bKash");
  await page.getByTestId("answer-no").first().click();
  await expect(page.getByTestId("answer")).toHaveCount(1);
  await page.getByTestId("answer-yes").click();
  await expect(page.getByText(en.errInvalidAmount)).toBeVisible();
  await page.getByTestId("answer-credit").fill("50");
  await fits(page);
  await page.getByTestId("answer-yes").click();
  await expect(page.getByTestId("answer")).toHaveCount(0);
  expect(sent).toEqual([{ accept: false, answer: "Not in my bKash", credit: null }, { accept: true, answer: null, credit: 50 }]);
});

test("the dealer counts goods and explains a difference", async ({ page }) => {
  let sent: unknown = null;
  await openAs(page, "dealer", "/dealer/receipts", (u, r) => {
    if (r.request().method() === "POST") { sent = r.request().postDataJSON(); return { id: 1 }; }
    return path(u) === "/trade/dealer/receipts" && !sent ? [{ day: "2026-12-20", lines: [{ product_id: 1, name: "Soap", cartons: 2, sent: 24 }] }] : undefined;
  });
  await page.getByTestId("got-save").click();
  await expect(page.getByText(en.rcNeedAll)).toBeVisible();
  await page.getByTestId("got-qty").fill("20");
  await page.getByTestId("got-save").click();
  await expect(page.getByText(en.rcNeedNote)).toBeVisible();
  await page.getByTestId("got-note").fill("Four broken");
  await fits(page);
  await page.getByTestId("got-save").click();
  await expect(page.getByText(en.rcEmpty)).toBeVisible();
  expect(sent).toEqual({ lines: [{ product_id: 1, qty: 20 }], note: "Four broken" });
});

test("the dealer sets a credit limit and closes a shop", async ({ page }) => {
  let sent: unknown = null;
  await openAs(page, "dealer", "/dealer/account?shop=7", (u, r) => {
    if (r.request().method() === "PUT") { sent = r.request().postDataJSON(); return { ok: true }; }
    return path(u) === "/trade/dealer/shops/7/account" ? { id: 7, name: "Rahim Store", phone: "+8801712345678", owner_name: "Rahim", credit_limit: null, closed: sent ? "temporary" : null, owed: 0, promised_day: null, unknown: 0, entries: [] } : undefined;
  });
  await page.getByText(en.shData).click();
  await page.getByTestId("shop-limit").fill("5000");
  await page.getByTestId("shop-state").selectOption("temporary");
  await fits(page);
  await page.getByTestId("shop-settings-save").click();
  await expect(page.getByText(en.shSaved)).toBeVisible();
  expect(sent).toEqual({ owner_name: "Rahim", phone: "+8801712345678", credit_limit: 5000, closed: "temporary" });
});

test("the dealer gives the open shops of today to another salesman and reads the report", async ({ page }) => {
  let sent: unknown = null;
  const man = (id: number, name: string) => ({ id, name, checked_in: true, market_id: 1, shops: [] });
  await openAs(page, "dealer", "/dealer/plan", (u, r) => {
    const p = path(u);
    if (p.endsWith("/hand-over")) { sent = r.request().postDataJSON(); return { moved: 3 }; }
    if (p === "/trade/dealer/period") return { sales: 900, collected: 500, credits: 0, orders: 3, cancelled: 1, failed: 1, products: [{ name: "Soap", qty: 90, amount: 900 }], shops: [], salesmen: [{ name: null, trips: 2, amount: 900 }], money: [{ method: "cash", amount: 500 }] };
    return p.endsWith("/day-plan") ? { day: u.searchParams.get("day"), status: "confirmed", auto_at: T, markets: [{ id: 1, name: "M1", closed_days: [], haat_days: [], ready: true }], salesmen: [man(1, "Karim"), man(2, "Jamal")], rest: [] } : undefined;
  });
  await page.getByTestId("plan-day").fill(day(0));
  await page.getByText(en.hoTitle).click();
  await page.getByTestId("ho-from").selectOption("1");
  await page.getByTestId("ho-to").selectOption("2");
  await fits(page);
  await page.getByTestId("ho-go").click();
  await expect(page.getByText("3 shops moved.")).toBeVisible();
  expect(sent).toEqual({ from_salesman: 1, to_salesman: 2 });
  await page.goto("/dealer/report");
  await expect(page.getByTestId("report-sums")).toContainText("৳900");
  await expect(page.getByTestId("rpMen")).toContainText(en.rpSelf);
  await fits(page);
});

test("a visit without an order says why and when to come back", async ({ page }) => {
  const sent: [string, Record<string, unknown> | null][] = [];
  await openAs(page, "sr", "/sr/shops/order?visit=5&shop=7", (u, r) => {
    const p = path(u);
    if (r.request().method() === "POST" && p.startsWith("/field") && p !== "/field/sr/phone") {
      if (p !== "/field/sr/phone") sent.push([p, p.endsWith("photos") ? null : r.request().postDataJSON()]);
      return p.endsWith("/end") ? { visit_id: 5, minutes: 3, failed: 0, failed_today: 0, order: null } : { id: "a", type: "image/jpeg", order_id: 9 };
    }
    if (p === "/field/sr/products") return [{ id: 1, name: "Soap", price: 10.5, case_size: 12, free: 40 }];
    if (p === "/field/sr/routes") return { day: day(0), market: { id: 1, name: "M1" }, routes: [{ id: 1, name: "R1", shops: [{ id: 7, name: "Rahim Store", owner_name: null, phone: null, seq: 1, visit_id: 5, status: null, owed: 0, promised_day: null, credit_limit: null, orders: [] }] }] };
    return undefined;
  });
  await expect(page.getByTestId("product-row")).toContainText("40 pieces free");
  await page.getByTestId("no-why").selectOption("no_money");
  await page.getByTestId("no-back").fill(day(2));
  await fits(page);
  await page.getByTestId("no-order").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject(["/field/sr/visits/5/end", { lines: [], cancel: false, outcome: "no_money", followup_day: day(2) }]);
});

test("the salesman reads targets against delivered goods", async ({ page }) => {
  await openAs(page, "sr", "/sr/month", (u) => path(u) === "/field/sr/month" ? { month: "2026-12", products: [{ product_id: 1, name: "Soap", target: 100, delivered: 25, amount: 250 }, { product_id: 2, name: "Tea", target: 0, delivered: 5, amount: 50 }], amount: 300, visits: 12, visits_with_order: 7, collected: 200 } : undefined);
  await expect(page.getByTestId("month-product").first()).toContainText("25 of 100 pieces");
  await expect(page.getByTestId("month-product").first()).toContainText("25%");
  await expect(page.getByTestId("month-product").nth(1)).toContainText("no target");
  await fits(page);
});

test("the company plans a price, sees dealers, receipts and changes", async ({ page }) => {
  let sent: unknown = null;
  await openAs(page, "company_user", "/company/trade/prices", (u, r) => {
    const p = path(u);
    if (r.request().method() === "POST" && p === "/trade/prices/1") { sent = r.request().postDataJSON(); return { ok: true }; }
    if (p === "/trade/prices") return [{ id: 1, sku: "S", name: "Soap", mrp: 12, price: 10, discontinued_on: null, source_tag: "simulated", changes: sent ? [{ id: 4, from_day: day(3), ptr: 11.5, old_ptr: null, waiting: true }] : [] }];
    if (p === "/trade/overview") return { day: day(0), dealers: [{ id: 1, name: "D1", phone: null, waiting: 2, late: 1, sales: 9000, owed: 4000, overdue: 1500, returns: 0, closings: 0, messages: 1, low_stock: ["Soap"] }, { id: 2, name: "D2", phone: null, waiting: 0, late: 0, sales: 0, owed: 0, overdue: 0, returns: 0, closings: 0, messages: 0, low_stock: null }] };
    if (p === "/trade/receipts") return [{ id: 1, day: "2026-12-20", dealer: "D1", note: "Four broken", received_at: T, source_tag: "real", differs: true, lines: [{ product_id: 1, name: "Soap", sent: 24, got: 20, differs: true }] }];
    if (p === "/trade/audit") return [{ at: T, kind: "price", what: "price", subject: "Soap", amount: 11.5, note: null, who: "m@test.local", role: "company_user" }, { at: T, kind: "stock", what: "receive", subject: "Soap", amount: 24, note: null, who: "d@test.local", role: "dealer" }];
    return undefined;
  });
  await expect(page.getByTestId("price-now")).toContainText("10");
  await page.getByTestId("price-new").fill("11.50");
  await page.getByTestId("price-day").fill(day(3));
  await page.getByTestId("price-save").click();
  await expect(page.getByTestId("price-change")).toContainText("Not started");
  expect(sent).toEqual({ ptr: 11.5, from_day: day(3) });
  await fits(page);
  await page.goto("/company/trade/overview");
  await expect(page.getByTestId("overview")).toContainText("Keeps no stock here");
  await fits(page);
  await page.goto("/company/trade/receipts");
  await expect(page.getByTestId("receipt")).toContainText("−4");
  await fits(page);
  await page.goto("/company/trade/audit");
  await page.getByTestId("audit-kind").selectOption("price");
  await expect(page.getByTestId("audit").locator("tbody tr")).toHaveCount(1);
  await fits(page);
});

test("a delivery of the salesman sends the place and a photo", async ({ page }) => {
  const sent: [string, Record<string, unknown> | null][] = [];
  await openAs(page, "sr", "/sr/deliver?order=9", (u, r) => {
    const p = path(u);
    if (r.request().method() === "POST" && p.startsWith("/field") && p !== "/field/sr/phone") { sent.push([p, p.endsWith("photos") ? null : r.request().postDataJSON()]); return { id: "a", type: "image/jpeg" }; }
    return p === "/field/sr/orders/9" ? { id: 9, order_no: "261220-9", shop: "Rahim Store", status: "placed", rest_open: false, return_reasons: [], lines: [{ product_id: 1, sku: "S", product_name: "Soap", qty: 2, left: 2, unit_price: 10.5, delivered_qty: null }] } : undefined;
  });
  await page.getByText(en.pfTitle).click();
  await page.getByTestId("photo-input").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByTestId("photos").locator("img")).toHaveCount(1);
  await page.getByTestId("collected-amount-9").fill("21");
  await fits(page);
  await page.getByTestId("submit-delivery-9").click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[0]).toMatchObject(["/field/sr/orders/9/deliver", { lon: 91.87, lat: 24.9 }]);
  expect(sent[1][0]).toBe("/field/sr/orders/9/photos");
  await page.getByRole("button", { name: en.invoice, exact: true }).click();
  await page.waitForURL("**/sr/invoice?order=9");
});

test("the Android app registers the phone, opens the tapped news and stops at sign-out", async ({ page }) => {
  const sent: [string, unknown][] = [];
  await openAs(page, "dealer", "/signin", (u, r) => {
    if (r.request().method() === "POST" && path(u).startsWith("/news")) { sent.push([path(u), r.request().postDataJSON()]); return { ok: true }; }
    return undefined;
  });
  await page.goto("/dealer?news=shop_payment");
  await page.waitForURL("**/dealer/messages");
  expect(sent).toEqual([]); // a browser has no such address
  await page.evaluate(() => { localStorage.setItem("ss_push", "phone-1"); dispatchEvent(new Event("ss_push")); });
  await expect.poll(() => sent).toEqual([["/news/device", { token: "phone-1", lang: "en" }]]);
  await page.getByTestId("sign-out").click();
  await expect.poll(() => sent.at(-1)).toEqual(["/news/device/off", { token: "phone-1" }]);
});
