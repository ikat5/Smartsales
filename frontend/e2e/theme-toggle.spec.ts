import { expect, test, type Page, type Route } from "@playwright/test";
import { NAV } from "../src/lib/nav";

type Role = keyof typeof NAV;

const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };
const EMPTY_FACTORY = {
  "/factory/production": { day: "2026-12-20", exists: false, output_kg: 0, wastage_pct: null, source_tag: null, recent_days: [] },
  "/factory/production/consumption": { date_from: "2026-12-14", date_to: "2026-12-20", rows: [], by_material: [], total_kg: 0, materials_count: 0, days_count: 0, source_tag: "real" },
  "/factory/production/wastage": { date_from: "2026-12-14", date_to: "2026-12-20", rows: [], trend: "flat", avg_wastage_pct: 0, high_wastage_days: 0, threshold_pct: 10, threshold_tag: "estimated", total_wastage_kg: 0, data_error_days: 0, source_tag: "real" },
} as Record<string, unknown>;
const EMPTY_REPORT = { date_from: "2026-12-14", date_to: "2026-12-20", group: "overall", columns: [], rows: [] };

test.use({ permissions: ["geolocation"], geolocation: { latitude: 24.8949, longitude: 91.8687 } });

/** Signs in as `role` with a faked API; `answer` can take over any address (return undefined for the default). */
async function openAs(page: Page, role: Role, path: string, answer: (url: URL, r: Route) => unknown = () => undefined) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const p = url.pathname.replace("/api", "");
    const json =
      answer(url, r) ??
      (p === "/company"
        ? COMPANY
        : p === "/engines"
          ? {}
          : p === "/company/sales-history"
            ? { next_week: null, window: { open: false, next_update_at: null, seconds_left: 0, interval_days: 7 } }
            : p === "/alerts"
              ? { unread: 0, items: [] }
              : EMPTY_FACTORY[p] ?? (p.includes("/reports/") ? EMPTY_REPORT : []));
    return r.fulfill({ json });
  });
  await page.addInitScript((me) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify(me));
  }, { user_id: "u", email: `${role}@test.local`, role, company_id: "c", company_slug: "c" });
  await page.goto(path);
}

async function trackDarkAtDcl(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __darkAtDcl?: boolean };
    document.addEventListener("DOMContentLoaded", () => {
      w.__darkAtDcl = document.documentElement.classList.contains("dark");
    });
  });
}

const isDark = (page: Page) => page.evaluate(() => document.documentElement.classList.contains("dark"));
const darkAtDcl = (page: Page) => page.evaluate(() => (window as unknown as { __darkAtDcl?: boolean }).__darkAtDcl);

test("fresh /company is dark at DOMContentLoaded", async ({ page }) => {
  await trackDarkAtDcl(page);
  await openAs(page, "company_user", "/company");
  await expect(page.getByTestId("theme-toggle")).toBeVisible();
  expect(await darkAtDcl(page)).toBe(true);
  expect(await isDark(page)).toBe(true);
});

test("clicking theme-toggle removes dark and reload stays light at DOMContentLoaded", async ({ page }) => {
  await trackDarkAtDcl(page);
  await openAs(page, "company_user", "/company");
  const toggle = page.getByTestId("theme-toggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await isDark(page)).toBe(false);

  await page.reload();
  await expect(page.getByTestId("theme-toggle")).toHaveAttribute("aria-pressed", "true");
  expect(await darkAtDcl(page)).toBe(false);
  expect(await isDark(page)).toBe(false);
});

test("fresh /sr is light at DOMContentLoaded", async ({ page }) => {
  await trackDarkAtDcl(page);
  await openAs(page, "sr", "/sr");
  await expect(page.getByTestId("theme-toggle")).toBeVisible();
  expect(await darkAtDcl(page)).toBe(false);
  expect(await isDark(page)).toBe(false);
  await page.getByTestId("theme-toggle").click();
  await expect.poll(() => isDark(page)).toBe(true);
});

test("Control+Shift+L toggles theme, but not while focused in an input", async ({ page }) => {
  await openAs(page, "company_user", "/company/alerts");
  await expect(page.getByTestId("theme-toggle")).toBeVisible();
  expect(await isDark(page)).toBe(true);

  await page.keyboard.press("Control+Shift+L");
  expect(await isDark(page)).toBe(false);

  const search = page.getByLabel("Search");
  await search.click();
  await page.keyboard.press("Control+Shift+L");
  expect(await isDark(page)).toBe(false);
});

test("with reduced motion emulated, theme switch is instant without view transition", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const w = window as unknown as { __vtCalls?: number };
    w.__vtCalls = 0;
    const orig = document.startViewTransition?.bind(document);
    if (orig) {
      document.startViewTransition = ((cb?: ViewTransitionUpdateCallback | StartViewTransitionOptions) => {
        w.__vtCalls = (w.__vtCalls ?? 0) + 1;
        return orig(cb);
      }) as Document["startViewTransition"];
    }
  });
  await openAs(page, "company_user", "/company");
  await page.getByTestId("theme-toggle").click();
  expect(await isDark(page)).toBe(false);
  const vtCalls = await page.evaluate(() => (window as unknown as { __vtCalls?: number }).__vtCalls ?? 0);
  expect(vtCalls).toBe(0);
});

test("zero hydration warnings on /company, /sr and /", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      const text = msg.text();
      if (/hydrat/i.test(text)) warnings.push(text);
    }
  });

  await page.goto("/");
  await expect(page.locator("body")).toBeVisible();

  await openAs(page, "company_user", "/company");
  await expect(page.getByTestId("theme-toggle")).toBeVisible();

  await openAs(page, "sr", "/sr");
  await expect(page.getByTestId("theme-toggle")).toBeVisible();

  expect(warnings).toEqual([]);
});
