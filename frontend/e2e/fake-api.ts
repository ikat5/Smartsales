import type { Page, Route } from "@playwright/test";
import type { Role } from "../src/lib/nav";

export type Theme = "dark" | "light";
export type Answer = (url: URL, r: Route) => unknown;

export const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };

export const EMPTY_FACTORY = {
  "/factory/production/consumption": { date_from: "2026-12-14", date_to: "2026-12-20", rows: [], by_material: [], total_kg: 0, materials_count: 0, days_count: 0, source_tag: "real" },
  "/factory/production/wastage": { date_from: "2026-12-14", date_to: "2026-12-20", rows: [], trend: "flat", avg_wastage_pct: 0, high_wastage_days: 0, threshold_pct: 10, threshold_tag: "estimated", total_wastage_kg: 0, data_error_days: 0, source_tag: "real" },
} as Record<string, unknown>;

/** Pages that read an object, not a list, need an object from the default answer too. */
export const EMPTY_OBJECTS: Record<string, unknown> = {
  "/engines": {},
  "/factory/production": { day: "2026-12-20", exists: false, output_kg: 0, wastage_pct: null, source_tag: null, recent_days: [] },
  "/admin/overview": { companies: [], totals: { companies: 0, users: 0, admins: 0, with_data: 0, analysed: 0 } },
};

// The data pages read objects, not lists, so the theme harness can render them.
export const DATA_PAGES = {
  "/uploads/templates": { required_files: ["products", "shops", "sales"], templates: { products: { required: ["sku", "name"], optional: ["mrp"], key: ["sku"] }, shops: { required: ["shop_id"], optional: [], key: ["shop_id"] }, sales: { required: ["week_start", "shop_id", "sku", "qty"], optional: [], key: [] } }, rules: { sales: "One row per shop, product and week." } },
  "/company/sales-history": { first_week: "2026-01-05", last_week: "2026-12-14", weeks: 50, rows: 1000, next_week: "2026-12-21", ready_from: null, window: { interval_days: 7, last_update_at: null, next_update_at: null, open: true, seconds_left: 0 } },
  "/about-data": { sources: { bbs: { title: "Bangladesh Census 2022", publisher: "BBS", url: "https://bbs.gov.bd", licence: "Public", as_of: "2022", use: "Population baseline" } } },
  "/benchmarks": { label: "public retail benchmark, not Sylhet data", items: [] },
} as Record<string, unknown>;

export const EMPTY_REPORT = { date_from: "2026-12-14", date_to: "2026-12-20", group: "overall", columns: [], rows: [] };

async function mockApi(page: Page, answer: Answer = () => undefined) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const p = url.pathname.replace("/api", "");
    const json = answer(url, r) ?? (p === "/company" ? COMPANY : p === "/alerts" ? { unread: 0, items: [] } : EMPTY_FACTORY[p] ?? EMPTY_OBJECTS[p] ?? DATA_PAGES[p] ?? (p.includes("/reports/") ? EMPTY_REPORT : []));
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
