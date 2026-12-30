import type { Page, Route } from "@playwright/test";
import type { Role } from "../src/lib/nav";
import DATA from "./fixtures/data-management.json" with { type: "json" }; // recorded answers of /data/*

export type Theme = "dark" | "light";
export type Answer = (url: URL, r: Route) => unknown;

export const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };

export const EMPTY_FACTORY = {
  "/factory/production/consumption": { date_from: "2026-12-14", date_to: "2026-12-20", rows: [], by_material: [], total_kg: 0, materials_count: 0, days_count: 0, source_tag: "real" },
  "/factory/production/wastage": { date_from: "2026-12-14", date_to: "2026-12-20", rows: [], trend: "flat", avg_wastage_pct: 0, high_wastage_days: 0, threshold_pct: 10, threshold_tag: "estimated", total_wastage_kg: 0, data_error_days: 0, source_tag: "real" },
} as Record<string, unknown>;

export const SHOP_NUMBERS = { id: 7, code: "S-7", name: "Rahim Store", owner_name: "Rahim", phone: "+8801712345678", address: "12 Main Road", closed: null, market_id: 1, market: "Colony Bazar", salesman_id: 5, salesman: "Kamal", lon: 91.87, lat: 24.9,
  orders: 6, requested: 1, pending: 1, completed: 3, cancelled: 1, delivered_qty: 42, sales: 4200, pending_qty: 5, pending_amount: 250, paid: 1200, credits: 0, older_dues: 0, last_order: "2026-12-19", last_delivery: "2026-12-18", next_delivery: "2026-12-21", last_payment: "2026-12-18", last_visit: "2026-12-19", owed: 3000, promised_day: "2026-12-28", unknown: 0 };
const WORK = { assigned: 10, completed: 8, visited: 8, orders: 3, sold: 2400, deliveries: 2, delivered_qty: 24, delivered_amount: 1800, collected: 900, returns: 1, new_shops: 1, verified_shops: 0 };
const SUMS = { ...WORK, present: 1, late: 0, leave: 0, absent: 0, completion_pct: 80 };
const WORKED = { ...WORK, day: "2026-12-20", state: "present", leave: null, checked_in_at: "2026-12-20T03:20:00Z" };
/** Pages that read an object, not a list, need an object from the default answer too. */
export const EMPTY_OBJECTS: Record<string, unknown> = {
  "/news": { unread: 0, items: [] },
  "/shops/me/refill": { needed: 3, products: [] },
  "/shops/me/orders/9/invoices": { order: { order_no: "261220-9", order_day: "2026-12-20", shop: "Rahim Store", owner_name: "Rahim", shop_phone: null, dealer: "D1", dealer_phone: null, dealer_address: null, company: "Test company", source_tag: "simulated" }, invoices: [{ number: "261220-9/1", at: "2026-12-21T05:00:00Z", lines: [{ product_id: 1, sku: "S", name: "Soap", qty: 2, unit_price: 10.5, amount: 21 }], total: 21, paid: 10, method: "cash" }] },
  "/field/sr/history": { days: [{ day: "2026-12-19", planned: 10, visited: 8, orders: 3, sold: 2400, collected: 900 }, { day: "2026-12-20", planned: 10, visited: 5, orders: 2, sold: 1200, collected: 0 }] },
  "/field/sr/history/2026-12-20": { day: "2026-12-20", visits: [{ id: 1, shop_id: 7, shop: "Rahim Store", at: "2026-12-20T04:00:00Z", left_at: null, productive: false, outcome: "no_need" }], orders: [], missed: [] },
  "/field/sr/month": { month: "2026-12", products: [], amount: 0, visits: 0, visits_with_order: 0, collected: 0 },
  "/trade/dealer/period": { date_from: "2026-12-01", date_to: "2026-12-20", sales: 0, collected: 0, credits: 0, older_dues: 0, orders: 0, cancelled: 0, failed: 0, completed: 0, pending: 0, bought: 0, bought_cartons: 0, paid_company: 0, delivered_qty: 0, returned_qty: 0, returned: [], products: [], shops: [], salesmen: [], money: [] },
  "/trade/dealer/board": { tracked: false, cover_days: 14, products: [] },
  "/trade/dealer/cash-book": { date_from: "2026-12-01", date_to: "2026-12-20", entries: [], more: false, methods: {}, with_salesmen: [], totals: { sales: 0, received: 0, handed_over: 0, credits: 0, to_company: 0, balance: 0 } },
  "/trade/dealer/performance": { date_from: "2026-12-01", date_to: "2026-12-20", salesmen: [{ ...SUMS, id: 1, name: "Rahim", days: [WORKED] }], days: [{ ...SUMS, day: "2026-12-20" }] },
  "/trade/dealer/shops/7/history": { shop: null, orders: [], returns: [], assignments: [] },
  "/field/sr/month-days": { month: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" }).slice(0, 7), totals: SUMS, days: [WORKED] },
  "/trade/overview": { day: "2026-12-20", dealers: [] },
  "/shops/join": { company: "Test company", shop_types: ["grocery"], max_photos: 4 },
  "/trade/dealer/today": { day: "2026-12-20", orders: { waiting: 0, today: 0, late: 0 }, money: { owed: 0, due: 0, due_shops: 0 }, salesmen: [], stock: { tracked: false, low: [] }, returns: 0, closings: 0, new_shops: 0, plan_saved: false, plan_auto_at: "2026-12-20T15:00:00Z" },
  "/field/sr/emergencies": { reports: [], transfers: [], given: [], team: [], holds: { goods: [], cash: 0 } },
  "/trade/emergencies": { rows: [], open: 0, response_min: null, resolution_min: null },
  "/trade/territories": { dealers: [], markets: [], areas: [], waiting: [], history: [] },
  "/trade/dealer/territory": { dealer: { name: "D1", active: true, lon: null, lat: null }, markets: [], areas: [] },
  "/trade/receivables": { day: "2026-12-20", dealers: [], total: 0, policy: { count_requests: true, count_approved: true, block: false }, books: { accounts: [], debit: 0, credit: 0, balanced: true } },
  "/geo/units": { type: "FeatureCollection", features: [] },
  "/trade/dealer/stock": { tracked: false, products: [], salesmen: [] },
  "/field/sr/routes": { day: "2026-12-20", market: null, routes: [] },
  "/field/sr/closing": { cash: 0, other: {}, stock: [], last: null },
  "/shops/me/account": { owed: 0, promised_day: null, unknown: 0, entries: [] },
  "/shops/me/returns": { reasons: [], returns: [] },
  "/trade/dealer/attendance": { today: "2026-12-20", salesmen: [{ id: 1, name: "Rahim", present: 1, late: 1, absent: 0, outs: 1, days: [{ day: "2026-12-20", market: "Zindabazar", checked_in_at: "2026-12-20T03:20:00Z", ended_at: null, status: "late", outs: [{ at: "2026-12-20T06:00:00Z", back: null }] }] }] },
  "/trade/dealer/live": { at: "2026-12-20T03:00:00Z", no_contact_min: 15, office: { name: "Rahman Traders", lon: 91.87, lat: 24.9 }, salesmen: [] },
  "/trade/dealer/route-settings": { extra_km: 5, extra_min: 60, early_min: 30, near_km: 1, most: 40, many: 5, end: "20:00", weekly_off: [4], visit_radius_m: 100, visit_accuracy_m: 50 },
  "/trade/dealer/missed/report": { since: "2026-12-14", until: "2026-12-20", salesmen: [] },
  "/trade/missed/report": { since: "2026-12-14", until: "2026-12-20", salesmen: [], waiting: [] },
  "/trade/dealer/buy": { tracked: false, cover_days: 14, products: [] },
  "/trade/dealer/morning": { day: "2026-12-20", tracked: false, salesmen: [] },
  "/trade/dealer/tips": { late: [], out: [] },
  "/trade/dealer/books": { accounts: [], debit: 0, credit: 0, balanced: true, shops_owe: 0, unknown: 0 },
  "/trade/dealer/dues": { total: 0, unknown: 0, shops: [] },
  "/trade/dealer/day-plan": { day: "2026-12-21", status: "suggested", auto_at: "2026-12-20T15:00:00Z", markets: [], salesmen: [], rest: [] },
  "/shops/tasks": { checklist: [], tasks: [] },
  "/shops/me": { shop_name: "Rahim Store", owner_name: "Rahim", phone: "+8801712345678", address: "12 Main Road", shop_type: "grocery", lon: 91.87, lat: 24.9, accuracy_m: null, location_source: "pin", status: "approved", photos: [], due_day: null, dealer: null, area: null, can_order: true, editable: false, timeline: [] },
  "/engines": {},
  "/company/shop-sales": { last_day: null, rows: [], latest: null },
  "/factory/production": { day: "2026-12-20", exists: false, output_kg: 0, wastage_pct: null, source_tag: null, recent_days: [] },
};

// The data pages read objects, not lists, so the theme harness can render them.
export const DATA_PAGES = {
  "/uploads/templates": { required_files: ["products", "shops", "sales"], templates: { products: { required: ["sku", "name"], optional: ["mrp"], key: ["sku"] }, shops: { required: ["shop_id"], optional: [], key: ["shop_id"] }, sales: { required: ["week_start", "shop_id", "sku", "qty"], optional: [], key: [] } }, rules: { sales: "One row per shop, product and week." } },
  "/company/sales-history": { first_week: "2026-01-05", last_week: "2026-12-14", weeks: 50, rows: 1000, next_week: "2026-12-21", ready_from: null, window: { interval_days: 7, last_update_at: null, next_update_at: null, open: true, seconds_left: 0 } },
  "/about-data": { sources: { bbs: { title: "Bangladesh Census 2022", publisher: "BBS", url: "https://bbs.gov.bd", licence: "Public", as_of: "2022", use: "Population baseline" } } },
  "/benchmarks": { label: "public retail benchmark, not Sylhet data", items: [] },
} as Record<string, unknown>;

const ADMIN_CO = { id: "c", slug: "c", name: "Test company", created_at: "2026-12-01T06:00:00Z", users: 1, shops: 0, products: 0, sales_rows: 0, sales_weeks: 0, last_upload: "2026-12-19T09:00:00Z", engines_done: 5, last_run: "2026-12-19T09:15:00Z" };

// Admin console pages crash on the `[]` default, so they get the smallest real shapes.
export const ADMIN = {
  "/admin/calendar": { dates: [{ event_key: "eid_ul_fitr", day: "2027-03-10", status: "expected", source: null }], weather: null },
  "/admin/overview": { companies: [ADMIN_CO], totals: { companies: 1, users: 1, admins: 1, with_data: 1, analysed: 1 } },
  "/admin/companies/c": {
    company: ADMIN_CO,
    users: [{ id: "u-1", email: "manager@test.local", phone: null, role: "company_user", salesman_id: null, dealer_id: null, created_at: "2026-12-01T06:00:00Z" }],
    salesmen: [], dealers: [],
    uploads: [{ kind: "sales", filename: "sales.csv", rows: 1, status: "loaded", created_at: "2026-12-19T09:00:00Z" }],
    engines: [{ engine: "engine.forecast", status: "succeeded", finished_at: "2026-12-19T09:15:00Z" }],
    window: { interval_days: 7, last_update_at: "2026-12-16T09:00:00Z", next_update_at: null, open: true },
  },
} as Record<string, unknown>;

export const EMPTY_REPORT = { date_from: "2026-12-14", date_to: "2026-12-20", group: "overall", columns: [], rows: [] };

// Engine pages that crash on `[]` get a 404, which they render as their "run the analysis" empty state.
const NO_RESULTS = Symbol("no-results");
const NOT_RUN = /^\/engines\/(forecast$|distribution|targets|routes|inventory)/;

async function mockApi(page: Page, answer: Answer = () => undefined) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const p = url.pathname.replace("/api", "");
    const json = answer(url, r) ?? (NOT_RUN.test(p) ? NO_RESULTS : p === "/company" ? COMPANY : p === "/alerts" ? { unread: 0, items: [] } : EMPTY_FACTORY[p] ?? ADMIN[p] ?? EMPTY_OBJECTS[p] ?? DATA_PAGES[p] ?? (DATA as Record<string, unknown>)[p] ?? (p.includes("/reports/") ? EMPTY_REPORT : []));
    if (json === NO_RESULTS) return r.fulfill({ status: 404, json: { detail: "no results yet" } });
    return r.fulfill({ json });
  });
}

/** Signs in as `role` with a faked API; `answer` can take over any address (return undefined for the default). */
export async function openAs(page: Page, role: Role, path: string, answer: Answer = () => undefined, theme?: Theme) {
  await mockApi(page, answer);
  const lang = process.env.THEME_LANG;
  await page.addInitScript(({ me, theme: t, lang: l }) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify(me));
    if (t) localStorage.setItem("salesgate-theme", t);
    if (l) localStorage.setItem("ss_lang", l);
  }, { me: { user_id: "u", email: `${role}@test.local`, role, company_id: "c", company_slug: "c" }, theme, lang });
  await page.goto(path);
}

/** Opens a public route (`/` or `/signin`) with the same faked API and no sign-in. */
export async function openPublic(page: Page, path: string, theme?: Theme) {
  await mockApi(page);
  const lang = process.env.THEME_LANG;
  if (theme || lang) {
    await page.addInitScript(({ theme: t, lang: l }) => {
      if (t) localStorage.setItem("salesgate-theme", t);
      if (l) localStorage.setItem("ss_lang", l);
    }, { theme, lang });
  }
  await page.goto(path);
}
