import { expect, test, type Page, type Route } from "@playwright/test";
import { bn, en } from "../src/lib/i18n";
import { NAV } from "../src/lib/nav";

// Menus and pages of every role, the alert bell, a report and the language switch. The API is faked in the browser, so this needs no login and no database.
type Role = keyof typeof NAV;

const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: true, profile: {} };
const alert = (id: number, kind: string, detail = {}) => ({ id, day: "2026-12-20", ts: "2026-12-20T03:00:00Z", kind, detail, seen_at: null, source_tag: "simulated", sr: "Hasan", sr_phone: "01711000001", market: "Colony Bazar", route: null });
// The SR pages sit behind the location gate (C2): share a location so they open.
test.use({ permissions: ["geolocation"], geolocation: { latitude: 24.8949, longitude: 91.8687 } });

const EMPTY_FACTORY = {
  "/factory/production/consumption": { date_from: "2026-12-14", date_to: "2026-12-20", rows: [], by_material: [], total_kg: 0, materials_count: 0, days_count: 0, source_tag: "real" },
  "/factory/production/wastage": { date_from: "2026-12-14", date_to: "2026-12-20", rows: [], trend: "flat", avg_wastage_pct: 0, high_wastage_days: 0, threshold_pct: 10, threshold_tag: "estimated", total_wastage_kg: 0, data_error_days: 0, source_tag: "real" },
} as Record<string, unknown>;
const EMPTY_REPORT = { date_from: "2026-12-14", date_to: "2026-12-20", group: "overall", columns: [], rows: [] };

/** Signs in as `role` with a faked API; `answer` can take over any address (return undefined for the default). */
async function openAs(page: Page, role: Role, path: string, answer: (url: URL, r: Route) => unknown = () => undefined) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const p = url.pathname.replace("/api", "");
    const json = answer(url, r) ?? (p === "/company" ? COMPANY : p === "/alerts" ? { unread: 0, items: [] } : EMPTY_FACTORY[p] ?? (p.includes("/reports/") ? EMPTY_REPORT : []));
    return r.fulfill({ json });
  });
  await page.addInitScript((me) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify(me));
  }, { user_id: "u", email: `${role}@test.local`, role, company_id: "c", company_slug: "c" });
  await page.goto(path);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const isNew = (href: string) => !href.startsWith("/company") || /^\/company\/(factory|trade|field)/.test(href);

for (const role of Object.keys(NAV) as Role[]) {
  for (const width of [1280, 1024, 360]) {
    test(`${role}: every new menu entry opens its page at ${width} px`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width, height: 800 });
      for (const n of NAV[role].flatMap((x) => x.pages ?? [x]).filter((x) => isNew(x.href))) {
        await openAs(page, role, n.href);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        if (NAV[role].length > 1) await expect(page.locator("nav a[aria-current=page]:visible").last()).toHaveText(n.tr ? bn[n.tr] : n.label); // Bangla is the default
        await expect(page.getByTestId("sign-out")).toBeInViewport({ ratio: 1 });
        expect(await overflow(page), `${n.href} overflow`).toBeLessThanOrEqual(0);
      }
      expect(errors).toEqual([]);
    });
  }
}

test("a role that opens another role's page is sent to its own area", async ({ page }) => {
  await openAs(page, "sr", "/company/trade");
  await page.waitForURL("**/sr");
  await openAs(page, "sr", "/admin");
  await page.waitForURL("**/sr");
});

test("the bell shows the unread count in red, pops up an on-time arrival and marks alerts as read", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-20T03:00:00Z") });
  let items = [alert(1, "late_arrival", { minutes_late: 10 })];
  const posts: unknown[] = [];
  await openAs(page, "company_user", "/company/trade", (url, r) => {
    if (url.pathname.endsWith("/alerts/seen")) {
      posts.push(r.request().postDataJSON());
      items = items.map((a) => ({ ...a, seen_at: "2026-12-20T03:05:00Z" as never }));
      return { marked: 2, unread: 0 };
    }
    if (url.pathname.endsWith("/alerts")) return { unread: items.filter((a) => !a.seen_at).length, items: [...items].reverse() };
  });
  await expect(page.getByTestId("alert-badge")).toHaveText("1");
  await expect(page.getByTestId("alert-toast")).toHaveCount(0); // old alerts do not pop up on the first load
  items.push(alert(2, "on_time_arrival"));
  await page.clock.runFor(30_000);
  await expect(page.getByTestId("alert-toast")).toContainText("Hasan, on the location, on time");
  await expect(page.getByTestId("alert-badge")).toHaveText("2");
  await page.clock.runFor(10_000);
  await expect(page.getByTestId("alert-toast")).toHaveCount(0);
  await page.getByTestId("alert-bell").click();
  await expect(page.getByTestId("alert-panel")).toContainText("Hasan arrived late by 10 min at Colony Bazar");
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByTestId("alert-badge")).toHaveCount(0);
  expect(posts).toEqual([{ up_to_id: 2 }]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("alert-panel")).toHaveCount(0);
});

for (const width of [1280, 360]) {
  test(`the alert report groups, searches and exports at ${width} px`, async ({ page }) => {
    const asked: string[] = [];
    await page.setViewportSize({ width, height: 800 });
    await openAs(page, "company_user", "/company/alerts", (url) => {
      if (!url.pathname.includes("/reports/")) return;
      asked.push(url.search);
      const person = url.searchParams.get("group") === "person";
      return {
        ...EMPTY_REPORT, group: url.searchParams.get("group"),
        columns: [...(person ? [{ key: "sr", label: "SR", kind: "text" }] : []), { key: "day", label: "Day", kind: "date" }, { key: "kind", label: "Alert", kind: "text" }, { key: "alerts", label: "Alerts", kind: "number" }],
        rows: url.searchParams.get("q") === "nobody" ? [] : [{ sr: "Hasan", day: "2026-12-20", kind: "Late arrival", alerts: 3, source_tag: "simulated" }],
      };
    });
    await expect(page.getByTestId("report-table")).toContainText("Late arrival");
    await expect(page.getByLabel("From")).toHaveValue("2026-12-14"); // the server's default dates
    const filters = async (go: () => Promise<unknown>) => { // below 768 px the filters live in a bottom sheet
      if (width < 768) await page.getByTestId("open-filters").click();
      await go();
      if (width < 768) await page.getByRole("button", { name: "Show results" }).click();
    };
    await filters(() => page.getByTestId("group").selectOption("person"));
    await expect(page.getByTestId("report-table")).toContainText("Hasan");
    const file = page.waitForEvent("download");
    await page.getByTestId("export-csv").click();
    expect((await file).suggestedFilename()).toBe("alerts_person_2026-12-14_2026-12-20.csv");
    expect(asked.at(-1)).toBe("?group=person&format=csv");
    await filters(() => page.getByLabel("Search").fill("nobody"));
    await expect(page.getByTestId("empty")).toContainText("Nothing to show");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test("SR pages start in Bangla and remember English", async ({ page }) => {
  await openAs(page, "sr", "/sr");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(bn.today);
  await page.getByTestId("language").getByText("EN").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en.today);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en.today);
});
