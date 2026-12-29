import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/lib/i18n";
import { openAs, type Answer } from "./fake-api";

// Dealer payments, areas, holidays, emergencies and the claim of a shop. The API is faked in the browser: no login, no database.
type Sent = { method: string; path: string; body: Record<string, unknown> };
const AT = "2027-03-03T05:00:00Z";
const EM = {
  id: 4, day: "2027-03-03", type: "tyre", note: "Nail near the bridge", lon: 91.8687, lat: 24.8949, accuracy_m: 9, reported_at: AT, can_continue: false, needs: "vehicle", status: "dealer_notified", end_status: null, resolution: null,
  salesman_id: 5, salesman: "Kamal", phone: "+8801712345678", dealer: "Rahman Traders", market: "Colony Bazar", affected: 2, paused: true, response_min: null, resolution_min: null, source_tag: "simulated",
};
const shop = (id: number, name: string, deliveries = 0) => ({ id, name, phone: null, salesman_id: 5, salesman: "Kamal", visited: false, deliveries });
const DETAIL = {
  ...EM, shops: [shop(1, "Rahim Store", 1), shop(2, "Karim Store"), { ...shop(3, "Ma Store"), visited: true }], photos: [], transfers: [], team: [{ id: 6, name: "Jamal", shops: 9, checked_in: true }],
  events: [{ at: AT, role: "sr", by: "Kamal", action: "report", note: "Nail near the bridge", to: null }, { at: AT, role: "server", by: null, action: "notify", note: null, to: null }],
  holds: { goods: [{ product_id: 1, name: "Lux Soap", qty: 6 }], cash: 300 },
};
const TRANSFER = { id: 8, emergency_id: 4, giver: "Kamal", taker: "Jamal", lines: [{ product_id: 1, name: "Lux Soap", qty: 4 }], cash: 200, status: "asked", note: null };
const entry = (x: object) => ({ kind: "delivery", id: null, day: "2027-03-01", method: null, reference: null, note: null, reversed: false, debit: 0, credit: 0, balance: 0, open: null, allocations: [], invoice: null, challans: [], unpriced: 0, ...x });
const ACCOUNT = {
  dealer: { id: 1, code: "D1", name: "Rahman Traders" }, balance: 1200, advance: 0, policy: { count_requests: true, count_approved: true, block: false }, credit: { limit: 1000, requested: 100, approved: 0, exposure: 1300, room: -300 },
  ages: { d0_30: 500, d31_60: 700, d61_90: 0, older: 0 }, unpriced: 0,
  entries: [entry({ kind: "payment", id: 11, day: "2027-03-02", method: "bkash", reference: "TX1", credit: 300, balance: 1200 }), entry({ debit: 500, balance: 1500, open: 500, invoice: "INV-270301-1", challans: ["CH-1"] }), entry({ day: "2027-01-20", debit: 1000, balance: 1000, open: 700, invoice: "INV-270120-1" })],
};
const RECEIVABLES = {
  day: "2027-03-03", total: 1200, policy: ACCOUNT.policy, books: { accounts: [{ account: "receivable", debit: 1500, credit: 300 }], debit: 1500, credit: 1500, balanced: true },
  dealers: [{ id: 1, code: "D1", name: "Rahman Traders", active: true, sent: 1500, paid: 300, balance: 1200, advance: 0, credit: ACCOUNT.credit, ages: ACCOUNT.ages }],
};
const dealer = (id: number, name: string, lon: number) => ({ id, code: `D${id}`, name, area: null, active: true, lon, lat: 24.89, phone: null, address: null, markets: [], logins: [], source_tag: "real" });
const DEALERS = [dealer(1, "Rahman Traders", 91.86), dealer(2, "Karim Traders", 91.95)];
const market = (id: number, name: string, dealer_id: number | null) => ({ id, name, dealer_id, lon: 91.87 + id / 100, lat: 24.9, shops: 12, upazila: "Upazila One", district: "District One" });
const AREAS = {
  dealers: DEALERS, markets: [market(1, "Colony Bazar", 1), market(2, "Station Bazar", null)], areas: [], waiting: [],
  history: [{ id: 1, dealer_id: 1, dealer: "Rahman Traders", kind: "market", name: "Colony Bazar", from_day: "2027-01-01", to_day: null, origin: "existing", reason: null, published_at: AT, published_by: null, applied: true, boundary: null }],
};
const HOLIDAY = { id: 3, name: "Weekly holiday", day: null, weekday: 4, from_day: "2027-01-01", to_day: null, dealers: null, areas: null, dealer_names: [], area_names: [], plans: 0 };
const units = (id: string, name: string) => ({ type: "FeatureCollection", features: [{ type: "Feature", id, geometry: null, properties: { id, name, level: "upazila" } }] });
const MINE = { reports: [{ ...EM, answers: [{ at: AT, action: "pause", note: "Wait there" }] }], transfers: [], given: [], team: [{ id: 6, name: "Jamal" }], holds: DETAIL.holds };
const CLAIM = { id: 77, name: "Old Store", owner_name: "Known Owner", phone: "+8801911111111", address: "Station Road", distance_m: 12, same_phone: false, has_account: false, rivals: [] };
const REQUEST = { id: 5, shop_name: "Rahim Store", owner_name: "Rahim", phone: "+8801712345678", address: "12 Main Road", shop_type: "grocery", lon: 91.87, lat: 24.9, accuracy_m: null, location_source: "pin", status: "pending", market_id: 1, market: "Colony Bazar", dealer: "Rahman Traders", salesman: null, salesman_id: null,
  due_day: null, area: "Ward 1", photos: [], created_at: AT, events: [], visits: [], duplicates: [], salesmen: [], routes: [], markets: [] };

const MAN = { id: 5, name: "Kamal", phone: "+8801712345678", market: "Colony Bazar", state: "online", lon: 91.8687, lat: 24.8949, seen_at: AT, last_at: AT, in_market: true, shops: 3, done: 1, next_shop: "Karim Store", problem: null,
  day: { state: "present", leave: null, orders: 2, deliveries: 1, delivered_qty: 10, delivered_amount: 1000, returns: 0 }, stops: [{ id: 1, name: "Rahim Store", lon: 91.87, lat: 24.9, done: false, owed: 500, pending: 1, pending_qty: 12, next_delivery: "2027-03-04", promised_day: null, last_payment: null }] };
const LIVE = { "/trade/dealer/live": { at: AT, no_contact_min: 15, office: null, salesmen: [MAN] },
  "/trade/dealer/live/5": { salesman: MAN, emergencies: [EM], goods: [], map: { demo: false, market: null, shops: [{ id: 1, name: "Rahim Store", lon: 91.87, lat: 24.9, visited: false, visited_at: null }], path: [] } } };
const GET: Record<string, unknown> = {
  ...LIVE,
  "/trade/emergencies": { rows: [EM], open: 1, response_min: 12, resolution_min: null }, "/trade/emergencies/4": DETAIL, "/field/sr/emergencies": MINE, "/trade/receivables": RECEIVABLES, "/trade/dealers/1/account": ACCOUNT,
  "/trade/dealers": DEALERS, "/trade/dealers/1": DEALERS[0], "/trade/territories": AREAS, "/geo/units": units("u1", "Upazila One"), "/trade/holidays": [HOLIDAY], "/trade/holidays/mine": [{ day: "2027-03-05", name: "Weekly holiday", markets: null }],
  "/trade/territories/suggestion": { rows: [{ market_id: 1, dealer_id: 1, why: "keep", km: 2, changes: false }, { market_id: 2, dealer_id: 2, why: "near", km: 4.2, changes: true }], without_place: [] },
  "/trade/dealer/territory": { dealer: { name: "Rahman Traders", active: true, lon: 91.86, lat: 24.89 }, areas: [{ id: 9, kind: "market", name: "Station Bazar", from_day: "2027-03-09", applied: false, boundary: null }],
    markets: [{ ...market(1, "Colony Bazar", 1), since: "2027-01-01", shops: [{ id: 1, name: "Rahim Store", phone: "+8801712345678", lon: 91.87, lat: 24.9 }] }] },
  "/shops/applications": [REQUEST], "/shops/applications/5": { ...REQUEST, claim: CLAIM }, "/field/markets": [],
};
const answer = (sent: Sent[], over: Record<string, unknown> = {}): Answer => (url, r) => {
  const p = url.pathname.replace("/api", ""), method = r.request().method();
  if (method !== "GET") { if (p !== "/field/sr/phone" && p !== "/news/seen") sent.push({ method, path: p, body: r.request().postDataJSON() }); return over[`${method} ${p}`] ?? { ok: true }; }
  return over[p] ?? GET[p];
};
test.use({ permissions: ["geolocation"], geolocation: { latitude: 24.8949, longitude: 91.8687 } });
async function open(page: Page, role: "company_user" | "dealer" | "sr" | "shop", path: string, sent: Sent[] = [], over = {}, lang = "en") {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(([r, l]) => {
    localStorage.setItem("ss_lang", l);
    const set = localStorage.setItem.bind(localStorage);
    Storage.prototype.setItem = function (k: string, v: string) { set(k, k === "ss_me" && r === "dealer" ? JSON.stringify({ ...JSON.parse(v), dealer_id: 1 }) : v); };
  }, [role, lang]);
  await openAs(page, role, path, answer(sent, over));
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

for (const lang of ["en", "bn"]) for (const [role, path, sign] of [
  ["dealer", "/dealer/emergencies", "emergency-row"], ["dealer", "/dealer/emergencies?id=4", "route-emergency"], ["dealer", "/dealer/area", "area-market"], ["dealer", "/dealer/attendance", "att-man"], ["dealer", "/dealer/company-account", "account-entries"], ["dealer", "/dealer/settings", "my-holidays"],
  ["sr", "/sr/emergency", "my-report"], ["sr", "/sr/me", "my-holidays"], ["company_user", "/company/trade/accounts", "receivables"], ["company_user", "/company/trade/areas", "area-markets"], ["company_user", "/company/trade/holidays", "holidays"], ["company_user", "/company/trade/emergencies", "emergencies"],
] as const) test(`${path} fits 360 px (${lang})`, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, role, path, [], {}, lang);
  await expect(page.getByTestId(sign).first()).toBeAttached();
  await fits(page);
  expect(errors).toEqual([]);
});

test("the dealer pauses the route and gives the shops to another salesman, with a reason", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "dealer", "/dealer/emergencies", sent, { "/trade/emergencies/4": { ...DETAIL, paused: false } });
  await page.getByTestId("emergency-row").click(); // the salesman's route opens, and the emergency is in it
  await expect(page.getByTestId("route-emergency")).toBeVisible();
  await expect(page.getByTestId("map").first()).toBeVisible();
  await expect(page.getByText(en.emHint)).toBeVisible();
  await page.getByTestId("em-assist").click();
  await expect(page.getByText(en.emNeedNote)).toBeVisible();
  await page.getByTestId("em-word").fill("Jamal is close");
  await page.getByTestId("em-pause").click();
  await expect.poll(() => sent.length).toBe(1);
  await page.getByText(`${en.emShops}: 2`).click(); // the visited shop is not there
  await page.getByLabel(/Karim Store/).uncheck();
  await page.getByTestId("em-word").fill("Jamal is close");
  await page.getByTestId("em-reassign").click();
  await expect.poll(() => sent).toEqual([
    { method: "POST", path: "/trade/emergencies/4/act", body: { action: "pause", note: "Jamal is close" } }, { method: "POST", path: "/trade/emergencies/4/reassign", body: { to_salesman_id: 6, shop_ids: [1], note: "Jamal is close" } }]);
});

test("the salesman goes on, and hands over no more than he holds", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/emergency", sent);
  await expect(page.getByTestId("my-report")).toContainText("Wait there");
  await page.getByTestId("go-on").click();
  await expect.poll(() => sent.map((s) => s.path)).toEqual(["/field/sr/emergencies/4/resume"]);
  await page.getByText(en.emGiveGoods, { exact: true }).click();
  await page.getByTestId("hand-qty").fill("7");
  await page.getByTestId("hand-save").click();
  await expect(page.getByText(en.emTooMuch)).toBeVisible();
  await page.getByTestId("hand-qty").fill("4");
  await page.getByTestId("hand-cash").fill("200");
  await page.getByTestId("hand-save").click();
  await expect.poll(() => sent[1]).toEqual({ method: "POST", path: "/field/sr/emergencies/4/transfers", body: { lines: [{ product_id: 1, qty: 4 }], cash: 200, to_salesman_id: 6, client_key: expect.any(String) } });
});

test("an open emergency on the daily page leaves the main button free", async ({ page }) => {
  const stop = { id: 7, name: "Rahim Store", lon: 91.87, lat: 24.9, area: "Ward 1", visited: false, visited_at: null };
  await open(page, "sr", "/sr/shops", [], { "/field/sr/today": { name: "Kamal", market: "Colony Bazar", attendance: { status: "on_time", checked_in_at: AT, distance_m: 5 }, ended_at: null },
    "/field/sr/route-map": { demo: false, market: { name: "Colony Bazar", fence: null }, shops: [stop], path: [] }, "POST /field/sr/directions": { km: 1.2, minutes: 3, kind: "road", path: [[91.8687, 24.8949], [91.87, 24.9]] } });
  await expect(page.getByText(/1[.]2 km/)).toBeVisible();
  await expect(page.getByTestId("emergency-line")).toContainText(en.emt_tyre);
  await page.getByTestId("go-shop").click({ trial: true });
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByTestId("report-emergency").click();
  await expect(page.getByTestId("my-report")).toBeVisible();
});

test("a report without internet waits on the phone", async ({ page, context }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/emergency", sent, { "/field/sr/emergencies": { ...MINE, reports: [] } });
  await expect(page.getByTestId("problem-form")).toBeVisible();
  await context.setOffline(true);
  await page.route("**/api/**", (r) => r.abort("internetdisconnected"));
  await page.getByTestId("problem-send").click();
  await expect(page.getByText(en.offSaved).first()).toBeVisible();
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("ss_outbox") ?? "[]"));
  expect(kept).toMatchObject([{ path: "/field/sr/emergencies", json: { type: "breakdown", can_continue: false } }]);
  expect(sent).toEqual([]);
});

test("the other salesman counts before anything is his", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "sr", "/sr/emergency", sent, { "/field/sr/emergencies": { ...MINE, reports: [], transfers: [TRANSFER] } });
  await expect(page.getByTestId("take")).toContainText("Lux Soap: 4");
  await page.getByTestId("take-no").click();
  await page.getByTestId("take-no").click();
  await expect(page.getByText(en.emNeedNote)).toBeVisible();
  await page.getByTestId("take-note").fill("Only 3 pieces");
  await page.getByTestId("take-no").click();
  await expect.poll(() => sent).toEqual([{ method: "POST", path: "/field/sr/transfers/8/answer", body: { accept: false, note: "Only 3 pieces" } }]);
});

test("the company books a payment for one invoice, asks before an advance, and takes one back", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "company_user", "/company/trade/accounts", sent);
  await page.getByRole("button", { name: "Open Rahman Traders" }).first().click();
  await page.getByTestId("pay-amount").fill("1500");
  await page.getByTestId("pay-how").selectOption("bank");
  await page.getByTestId("pay-save").click();
  await expect(page.getByText("Enter the transaction number.")).toBeVisible();
  await page.getByTestId("pay-ref").fill("B-9");
  await page.getByText("Choose the invoices it pays").click();
  await page.getByTestId("pay-invoice").last().fill("500");
  await page.getByTestId("pay-save").click();
  await expect(page.getByText("stays as an advance")).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByTestId("pay-yes").click();
  await expect.poll(() => sent[0]).toMatchObject({ path: "/trade/dealers/1/payments", body: { amount: 1500, method: "bank", reference: "B-9", advance: true, allocations: [{ day: "2027-03-01", amount: 500 }] } });
  await page.getByTestId("take-back").first().click();
  await page.getByTestId("take-back-yes").click();
  await expect(page.getByText("Write the reason.")).toBeVisible();
  await page.getByTestId("take-back-why").fill("Wrong dealer");
  await page.getByTestId("take-back-yes").click();
  await expect.poll(() => sent[1]).toEqual({ method: "POST", path: "/trade/cash/11/reverse", body: { reason: "Wrong dealer" } });
});

test("a suggestion is only a list until the company publishes it", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "company_user", "/company/trade/areas", sent);
  await page.getByTestId("suggest").click();
  await page.getByTestId("use-suggestion").click();
  await expect(page.getByTestId("area-markets")).toContainText("The closest dealer, about 4.2 km");
  expect(sent).toEqual([]);
  await page.getByTestId("publish").click();
  await expect.poll(() => sent[0]).toMatchObject({ path: "/trade/territories/publish", body: { origin: "suggested", items: [{ kind: "market", market_id: 2, dealer_id: 2 }] } });
  await page.getByTestId("area-unit").selectOption("u1");
  await page.getByTestId("area-dealer").selectOption("1");
  await page.getByTestId("area-publish").click();
  await expect.poll(() => sent[1]).toMatchObject({ body: { items: [{ kind: "upazila", unit_id: "u1", dealer_id: 1 }] } });
});

test("the company adds and removes a holiday", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "company_user", "/company/trade/holidays", sent);
  await page.getByTestId("holiday-name").fill("Eid");
  await page.getByTestId("holiday-save").click();
  await expect(page.getByText("Pick the date.")).toBeVisible();
  await page.getByTestId("holiday-day").fill("2030-03-20");
  await page.getByTestId("holiday-who").selectOption("dealers");
  await page.getByLabel("Karim Traders").check();
  await page.getByTestId("holiday-save").click();
  await expect.poll(() => sent[0]).toEqual({ method: "POST", path: "/trade/holidays", body: { name: "Eid", day: "2030-03-20", dealers: [2], areas: [] } });
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByTestId("holiday-remove-yes").click();
  await expect.poll(() => sent[1]?.path).toBe("/trade/holidays/3");
});

test("the dealer checks a claimed shop and says how", async ({ page }) => {
  const sent: Sent[] = [];
  await open(page, "dealer", "/dealer/shops", sent);
  await page.getByTestId("request").click();
  await expect(page.getByTestId("claim-check")).toContainText(en.clmOtherNo);
  await expect(page.getByTestId("req-approve")).toHaveCount(0);
  await page.getByTestId("claim-how").selectOption("papers");
  await page.getByTestId("claim-reason").fill("Saw the licence");
  await fits(page);
  await page.getByTestId("claim-ok").click();
  await expect.poll(() => sent).toEqual([{ method: "POST", path: "/shops/applications/5/link", body: { verified_how: "papers", reason: "Saw the licence", replace: false } }]);
});

test("an owner claims a shop near by", async ({ page }) => {
  const sent: Sent[] = [];
  const me = { ...REQUEST, can_order: false, editable: true, timeline: [], claim_shop_id: null, claim_shop: null };
  await open(page, "shop", "/shop/me", sent, { "/shops/me": me, "/shops/me/claimable": [{ id: 77, name: "Old Store", distance_m: 12 }] });
  await page.getByTestId("claim-find").click();
  await page.getByTestId("claim-pick").click();
  await expect.poll(() => sent).toEqual([{ method: "PUT", path: "/shops/me/claim", body: { shop_id: 77 } }]);
});

test("an order above the credit limit needs a second yes", async ({ page }) => {
  const sent: Sent[] = [];
  const order = { id: 4, dealer: "Rahman Traders", status: "asked", note: null, asked_at: AT, decided_at: null, answer: null, challan_no: null, sent_day: null, total: 500, approved_total: null, lines: [{ product_id: 1, name: "Lux Soap", cartons: 5, price: 100 }] };
  await open(page, "company_user", "/company/trade/orders", sent, { "/trade/company-orders": [order] });
  await page.route("**/api/trade/company-orders/4/decide", (r) => (r.request().postDataJSON().limit_ok ? r.fallback() : r.fulfill({ status: 428, json: { detail: "This takes the dealer over the limit." } })));
  await page.getByTestId("order-approve").click();
  await expect(page.getByText("This takes the dealer over the limit.")).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByTestId("order-over").click();
  await expect.poll(() => sent).toEqual([{ method: "POST", path: "/trade/company-orders/4/decide", body: { lines: [{ product_id: 1, cartons: 5 }], answer: null, limit_ok: true } }]);
});
