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
  await page.getByTestId("i-paid").click();
  await page.getByTestId("paid-amount").fill("100");
  await page.getByTestId("paid-send").click();
  await expect(page.getByText(en.msgNeedRef)).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByTestId("paid-ref").fill("TX1");
  await page.getByTestId("paid-send").click();
  await page.getByText("Your messages: 1").click();
  await expect(page.getByTestId("message")).toContainText("Not in my bKash");
  await page.getByTestId("entry").click();
  await expect(page.getByTestId("entry-open")).toContainText("300");
  await page.getByTestId("wrong").click();
  await page.getByTestId("wrong-note").fill("Only one box came");
  await fits(page);
  await page.getByTestId("wrong-send").click();
  await expect(page.getByTestId("entry-detail")).toBeHidden();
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
  await page.goto("/shop/goods");
  await expect(page.getByTestId("in-stock")).toHaveText(en.notInStock);
  await page.goto("/shop/buy");
  await expect(page.getByTestId("refill")).toHaveCount(1);
  await expect(page.getByTestId("refill")).toContainText("Usually every 7 days; the last time 8 days ago (4 deliveries)");
  await page.getByTestId("refill-add").click();
  await expect(page.getByTestId("qty")).toHaveValue("12");
  await fits(page);
  await expect(page.getByTestId("limit-over")).toContainText("৳ 60");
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
  expect(sent).toEqual({ lines: [{ product_id: 1, qty: 20, damaged: 0 }], note: "Four broken", more: false, client_key: expect.any(String) });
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
    if (p === "/trade/dealer/period") return { sales: 900, collected: 500, credits: 0, orders: 3, cancelled: 1, failed: 1, completed: 2, pending: 0, bought: 0, bought_cartons: 0, paid_company: 0, delivered_qty: 90, returned_qty: 0, returned: [], products: [{ name: "Soap", qty: 90, amount: 900 }], shops: [], salesmen: [{ name: null, trips: 2, amount: 900 }], money: [{ method: "cash", amount: 500 }] };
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
  await expect(page.getByTestId("report-sums")).toContainText("৳ 900");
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
  await expect(page.getByTestId("product-row")).toContainText("40");
  await page.getByTestId("ask-why").click();
  await page.getByTestId("answer-due").click();
  await page.getByTestId("no-back").fill(day(2));
  await fits(page);
  await page.getByTestId("no-order").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject(["/field/sr/visits/5/end", { lines: [], cancel: false, outcome: "due", followup_day: day(2) }]);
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
  await page.goto("/dealer/settings");
  await page.getByTestId("sign-out").click();
  await expect.poll(() => sent.at(-1)).toEqual(["/news/device/off", { token: "phone-1" }]);
});

test("the company approves a part of a dealer's order, sends it, and reads the missed shops", async ({ page }) => {
  const sent: [string, unknown][] = [];
  const o = { id: 4, dealer_id: 1, dealer: "Rahman", status: "asked", lines: [{ product_id: 1, name: "Soap", cartons: 5, price: 720 }], note: null, asked_at: T, decided_at: null as string | null, answer: null as string | null, challan_no: null as string | null, sent_day: null as string | null, total: 3600, approved_total: null as number | null };
  await openAs(page, "company_user", "/company/trade/orders", (u, r) => {
    const p = path(u);
    if (r.request().method() === "POST") {
      sent.push([p, r.request().postDataJSON()]);
      if (p.endsWith("/decide")) Object.assign(o, { status: "approved", decided_at: T, approved_total: 2160, answer: "Three are left", lines: [{ ...o.lines[0], approved: 3 }] });
      else Object.assign(o, { status: "sent", challan_no: "CH-261220-4", sent_day: "2026-12-20" });
      return {};
    }
    if (p === "/trade/company-orders") return [o];
    return p === "/trade/missed/report" ? { since: "2026-12-14", until: "2026-12-20", salesmen: [{ id: 1, name: "Kamal", dealer: "Rahman", planned: 10, visited: 8, missed: 2, moved: 1, moved_visited: 1, reasons: { no_time: 2 } }], waiting: [{ shop: "Rahim Store", salesman: "Kamal", dealer: "Rahman", missed_days: 3, from_day: "2026-12-18", status: "ask", to_day: null }] } : undefined;
  });
  await page.getByTestId("approve-qty").fill("3");
  await page.getByTestId("order-approve").click();
  await expect(page.getByText("Write why the dealer gets less")).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByTestId("order-answer").fill("Three are left");
  await page.getByTestId("order-approve").click();
  await page.getByTestId("order-send").click();
  await expect(page.getByTestId("challan")).toContainText("CH-261220-4");
  expect(sent).toEqual([["/trade/company-orders/4/decide", { lines: [{ product_id: 1, cartons: 3 }], answer: "Three are left" }], ["/trade/company-orders/4/send", { day: day(0) }]]);
  await fits(page);
  await page.goto("/company/trade/missed");
  await expect(page.getByTestId("missed-table")).toContainText("Kamal");
  await expect(page.getByTestId("missed-waiting")).toContainText("The dealer must decide");
  await fits(page);
});

test("the dealer orders cartons, sees missed and doubtful visits, and sets a day off", async ({ page }) => {
  const sent: [string, Record<string, unknown>][] = [];
  await openAs(page, "dealer", "/dealer/buy", (u, r) => {
    const p = path(u);
    if (r.request().method() !== "GET") { sent.push([p, r.request().postDataJSON()]); return { id: 1, ok: true }; }
    if (p === "/trade/dealer/buy") return { tracked: true, cover_days: 14, products: [{ id: 1, name: "Soap", category: null, case_size: 72, price: 720, picture: null, free: 10, days_left: 2, low: true, suggested: 5 }] };
    if (p === "/trade/dealer/visits/doubtful") return [{ id: 3, visit_ts: T, shop: "Rahim Store", salesman: "Kamal", verdict: "check", verdict_why: "rough_gps", distance_m: 20, end_distance_m: 25, comment: null, has_order: false }];
    return undefined;
  });
  await expect(page.getByTestId("suggested")).toContainText("5");
  await page.getByTestId("qty-more").click();
  await page.getByTestId("buy-review").click();
  await fits(page);
  await page.getByTestId("buy-send").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject(["/trade/dealer/company-orders", { lines: [{ product_id: 1, cartons: 5 }] }]);
  await page.goto("/dealer/visits");
  await expect(page.getByRole("main")).toContainText("Rahim Store");
  await fits(page);
});

test("the dealer gives morning goods, accepts a count that differs, and reads suggestions and the books", async ({ page }) => {
  const sent: [string, Record<string, unknown>][] = [];
  const line = { product_id: 1, name: "Soap", qty: 8, counted: 6 };
  await openAs(page, "dealer", "/dealer/morning", (u, r) => {
    const p = path(u);
    if (r.request().method() !== "GET") { sent.push([p, r.request().postDataJSON()]); return { ok: true }; }
    if (p === "/trade/dealer/stock") return { tracked: true, products: [1, 2].map((id) => ({ id, name: ["Soap", "Juice"][id - 1], case_size: 24, picture: null, store: 50, with_salesmen: 0, damaged: 0, ordered: 0, free: 50, days_left: 5, low: false })), salesmen: [] };
    if (p === "/trade/dealer/morning") return { day: "2026-12-20", tracked: true, salesmen: [{ id: 1, name: "Kamal", shops: 2, lines: [{ product_id: 1, name: "Soap", need: 12, have: 2, suggested: 9, short: 1 }], given: [{ id: 7, salesman_id: 1, day: "2026-12-20", given_at: T, confirmed_at: T, note: "Two are missing", state: "differs", lines: [line] }] }, { id: 2, name: "Jamal", shops: 0, lines: [], given: [] }] };
    if (p === "/trade/dealer/tips") return { late: [{ id: 1, name: "Rahim Store", phone: null, owed: 500, broken: 2, promises: 3, oldest_days: 40 }], out: [{ id: 2, name: "Hazi Store", phone: null, products: [{ product_id: 1, name: "Soap", qty: 12, gap_days: 7, since_days: 9 }] }] };
    if (p === "/trade/dealer/books") return { accounts: [{ account: "receivable", debit: 500, credit: 100 }, { account: "sales", debit: 0, credit: 400 }], debit: 500, credit: 500, balanced: true, shops_owe: 400, unknown: 0 };
    if (p === "/trade/dealer/period") return { sales: 400, collected: 100, credits: 0, orders: 1, cancelled: 0, failed: 0, completed: 1, pending: 0, bought: 0, bought_cartons: 0, paid_company: 0, delivered_qty: 0, returned_qty: 0, returned: [], products: [], shops: [], salesmen: [], money: [] };
    return undefined;
  });
  await expect(page.getByTestId("given")).toContainText("6 of 8");
  await page.getByTestId("count-accept").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0][0]).toBe("/trade/dealer/morning/7/accept");
  await fits(page);
  await page.getByTestId("give-row").getByTestId("qty-more").click();
  await page.getByTestId("give").click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject(["/trade/dealer/morning", { salesman_id: 1, lines: [{ product_id: 1, qty: 10 }] }]);
  await page.getByText(en.moExtra, { exact: true }).click(); // goods besides the orders are a hand-over of their own
  await page.getByTestId("give-other").filter({ hasText: "Juice" }).getByTestId("qty-more").click();
  await page.getByTestId("give-extra").click();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2]).toMatchObject(["/trade/dealer/morning", { salesman_id: 1, extra: true, lines: [{ product_id: 2, qty: 1 }] }]);
  await page.goto("/dealer/tips");
  await expect(page.getByTestId("tip-late")).toContainText("missed 2 of 3 payment days");
  await expect(page.getByTestId("tip-out")).toContainText("Soap, usually every 7 days, last 9 days ago");
  await fits(page);
  await page.goto("/dealer/report");
  await page.getByText(en.bkTitle, { exact: true }).click();
  await expect(page.getByTestId("books")).toContainText("Both sides match");
  await fits(page);
});

test("the salesman counts the morning goods and writes what is different", async ({ page }) => {
  let sent: unknown = null;
  await openAs(page, "sr", "/sr/closing", (u, r) => {
    if (path(u) === "/field/sr/morning") return sent ? [] : [{ id: 7, salesman_id: 1, day: "2026-12-20", given_at: T, confirmed_at: null, note: null, state: "waits", lines: [{ product_id: 1, name: "Soap", qty: 8, counted: null }] }];
    if (path(u) === "/field/sr/morning/7/confirm") { sent = r.request().postDataJSON(); return []; }
    return undefined;
  });
  await page.getByTestId("morning-goods").getByTestId("qty-less").click();
  await page.getByTestId("morning-ok").click();
  await expect(page.getByText(en.moNeedNote)).toBeVisible();
  expect(sent).toBeNull();
  await page.getByTestId("morning-note").fill("One is broken");
  await fits(page);
  await page.getByTestId("morning-ok").click();
  await expect(page.getByTestId("morning-goods")).toBeHidden();
  expect(sent).toEqual({ lines: [{ product_id: 1, qty: 7 }], note: "One is broken" });
});

test("the dealer notes damaged pieces with a photo when goods arrive", async ({ page }) => {
  const sent: [string, unknown][] = [];
  await openAs(page, "dealer", "/dealer/receipts", (u, r) => {
    const p = path(u);
    if (r.request().method() === "POST") { sent.push([p, p.endsWith("/photos") ? "photo" : r.request().postDataJSON()]); return { id: "1" }; }
    return p === "/trade/dealer/receipts" && !sent.length ? [{ day: "2026-12-20", lines: [{ product_id: 1, name: "Soap", cartons: 2, sent: 24 }] }] : undefined;
  });
  await page.getByTestId("got-qty").fill("24");
  await page.getByText(en.rcDamaged, { exact: true }).click();
  await page.getByTestId("damaged-qty").fill("3");
  await page.locator("input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await page.getByTestId("got-save").click();
  await expect(page.getByText(en.rcNeedNote)).toBeVisible();
  await page.getByTestId("got-note").fill("Wet boxes");
  await page.getByTestId("got-save").click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent).toEqual([["/trade/dealer/receipts/2026-12-20", { lines: [{ product_id: 1, qty: 24, damaged: 3 }], note: "Wet boxes", more: false, client_key: expect.any(String) }], ["/trade/dealer/receipts/2026-12-20/photos", "photo"]]);
});
