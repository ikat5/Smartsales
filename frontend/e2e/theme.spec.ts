import { expect, test } from "@playwright/test";
import { composite, contrast, minContrast, parseRgb } from "../src/lib/contrast";
import { NAV, type Role } from "../src/lib/nav";
import { openAs, openPublic, type Theme } from "./fake-api";

// Share a location so SR pages pass the location gate (C2).
test.use({ permissions: ["geolocation"], geolocation: { latitude: 24.8949, longitude: 91.8687 } });

type Entry = { path: string; role: Role | null };

const THEMES: Theme[] = ["dark", "light"];
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

function collectRoutes(): Entry[] {
  const seen = new Map<string, Entry>();
  const add = (path: string, role: Role | null) => {
    if (!seen.has(path)) seen.set(path, { path, role });
  };

  add("/", null);
  add("/signin", null);

  for (const role of Object.keys(NAV) as (keyof typeof NAV)[]) {
    for (const item of NAV[role]) {
      for (const page of item.pages ?? [item]) add(page.href, role);
    }
  }

  add("/admin", "admin");
  add("/admin/data", "admin");
  add("/admin/companies/c", "admin");
  add("/company/trade/reports/daily-trade", "company_user");
  add("/sr/shops/order", "sr");
  add("/sr/month", "sr");
  add("/sr/history", "sr");
  add("/sr/new-order", "sr");
  add("/shop/goods", "shop");
  add("/shop/invoice?order=9", "shop");
  add("/sr/emergency", "sr");
  for (const p of ["messages", "receipts", "report", "morning", "tips", "emergencies", "area", "company-account"]) add(`/dealer/${p}`, "dealer");
  for (const p of ["overview", "prices", "receipts", "audit", "accounts", "areas", "holidays", "emergencies"]) add(`/company/trade/${p}`, "company_user");
  for (const p of ["setup", "weekly", "alerts", "about"]) add(`/company/${p}`, "company_user"); // Jump-to pages with no menu entry

  const filter = (process.env.THEME_ROUTES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const all = [...seen.values()];
  if (!filter.length) return all;
  return all.filter(({ path }) =>
    filter.some((rule) => (rule.endsWith("$") ? path === rule.slice(0, -1) : path.startsWith(rule))),
  );
}

const slugFor = (path: string) => (path === "/" ? "home" : path.slice(1).replaceAll("/", "_").replace(/\?.*/, ""));

for (const { path, role } of collectRoutes()) {
  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      test(`${path} [${theme} ${vp.width}px]`, async ({ page }) => {
        const pageErrors: string[] = [];
        page.on("pageerror", (e) => pageErrors.push(e.message));

        await page.setViewportSize(vp);
        if (role === null) await openPublic(page, path, theme);
        else await openAs(page, role, path, undefined, theme);

        await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        await page.waitForTimeout(600);

        await page.screenshot({
          path: `test-results/shots/${theme}/${vp.width}/${slugFor(path)}.png`,
          fullPage: true,
        });

        const { isDark, overflow, bodyBg, samples } = await page.evaluate(() => {
          const hasAlpha = (c: string) =>
            Boolean(c) &&
            c !== "transparent" &&
            c !== "rgba(0, 0, 0, 0)" &&
            !/,\s*0(?:\.0+)?\s*\)$/.test(c) &&
            !/\/\s*0(?:\.0+)?%?\s*\)$/.test(c);

          const bodyBg = getComputedStyle(document.body).backgroundColor;
          const out: { text: string; color: string; bg: string; size: number; weight: number }[] = [];

          for (const el of document.body.querySelectorAll("*")) {
            let direct = "";
            for (const n of el.childNodes) {
              if (n.nodeType === Node.TEXT_NODE && n.textContent) direct += n.textContent;
            }
            const text = direct.replace(/\s+/g, " ").trim();
            if (!text) continue;
            if (!el.checkVisibility()) continue;
            if (el.closest('[aria-hidden="true"], :disabled, [data-contrast-skip], svg')) continue;

            let opaque = true;
            for (let cur: Element | null = el; cur; cur = cur.parentElement) {
              if (parseFloat(getComputedStyle(cur).opacity) < 1) {
                opaque = false;
                break;
              }
            }
            if (!opaque) continue;

            let bg = bodyBg;
            for (let cur: Element | null = el; cur; cur = cur.parentElement) {
              const cs = getComputedStyle(cur);
              if (cs.backgroundImage && cs.backgroundImage !== "none") {
                bg = "image";
                break;
              }
              if (hasAlpha(cs.backgroundColor)) {
                bg = cs.backgroundColor;
                break;
              }
            }

            const cs = getComputedStyle(el);
            out.push({
              text: text.slice(0, 40),
              color: cs.color,
              bg,
              size: parseFloat(cs.fontSize),
              weight: Number(cs.fontWeight) || 400,
            });
          }

          return {
            isDark: document.documentElement.classList.contains("dark"),
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            bodyBg,
            samples: out,
          };
        });

        const baseParsed = parseRgb(bodyBg);
        const fallback = theme === "dark" ? { r: 10, g: 13, b: 20 } : { r: 246, g: 248, b: 251 };
        const pageBase = baseParsed && baseParsed.a > 0 ? baseParsed : fallback;

        const contrastFailures: string[] = [];
        for (const s of samples) {
          if (s.bg === "image") continue;
          const fgRgb = parseRgb(s.color);
          const bgRgb = parseRgb(s.bg);
          if (!fgRgb || !bgRgb) continue;

          const bgHex = bgRgb.a < 1 ? composite(bgRgb, pageBase) : composite({ ...bgRgb, a: 1 }, pageBase);
          const bgOpaque = {
            r: parseInt(bgHex.slice(1, 3), 16),
            g: parseInt(bgHex.slice(3, 5), 16),
            b: parseInt(bgHex.slice(5, 7), 16),
          };
          const fgHex = composite(fgRgb, bgOpaque);
          const ratio = contrast(fgHex, bgHex);
          const needed = minContrast(s.size, s.weight);
          if (ratio < needed) {
            contrastFailures.push(`"${s.text}" ${fgHex} on ${bgHex} = ${ratio.toFixed(2)} (needs ${needed})`);
          }
        }

        const problems: string[] = [];
        if (isDark !== (theme === "dark")) {
          problems.push(`Expected html.dark=${theme === "dark"}, got ${isDark}`);
        }
        if (pageErrors.length) {
          problems.push(`Page errors (${pageErrors.length}):\n  ${pageErrors.join("\n  ")}`);
        }
        if (overflow > 1) {
          problems.push(`Horizontal overflow: ${overflow}px (max 1px)`);
        }
        if (contrastFailures.length) {
          const shown = contrastFailures.slice(0, 20).join("\n  ");
          const more = contrastFailures.length > 20 ? `\n  ... and ${contrastFailures.length - 20} more` : "";
          problems.push(`Contrast failures (${contrastFailures.length}):\n  ${shown}${more}`);
        }

        // SR and dealer pages run on phones in the sun: no continuous animation (SALESGATE.md section 8)
        if (/^\/(sr|dealer)(\/|$)/.test(path)) {
          const loops = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).length);
          if (loops) problems.push(`Infinite animations: ${loops}`);
        }

        expect(problems, problems.join("\n\n")).toEqual([]);
      });
    }
  }
}

// DEMO_SHOTS=1 npx playwright test theme -g "demo shot": the screens the home page shows (public/demo/{sr,dashboard,dealer,field}-<theme>.jpg).
const SHOPS = Array.from({ length: 14 }, (_, i) => ({
  id: i + 1, name: `Shop ${i + 1}`, lon: 91.86 + i * 0.002, lat: 24.89 + (i % 3) * 0.002, area: "Zindabazar",
  visited: i < 6, visited_at: i < 6 ? `2026-12-21T0${4 + (i >> 1)}:${(i % 2) * 30 + 10}:00Z` : null,
}));
if (process.env.DEMO_SHOTS === "1") {
  for (const theme of THEMES) {
    test(`demo shot sr-${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => localStorage.setItem("ss_lang", "en"));
      await openAs(page, "sr", "/sr", (url) => {
        const p = url.pathname.replace("/api", "");
        if (p === "/field/sr/today") return { name: "Rahim", market: "Zindabazar", attendance: { status: "on_time", checked_in_at: "2026-12-21T03:41:00Z", distance_m: 20 } };
        if (p === "/field/sr/route-map") return { demo: false, market: { name: "Zindabazar", fence: null }, shops: SHOPS, path: [] };
      }, theme);
      await expect(page.getByTestId("check-in-time")).toHaveText("09:41");
      await page.waitForTimeout(800);
      await page.screenshot({ path: `public/demo/sr-${theme}.jpg`, type: "jpeg", quality: 85 });
    });
  }

  // Desktop screens, 1440 x 900, JPEG 80, with the same fakes the dashboard, dealer-board and field-live specs use.
  const TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const rep = (rows: object[]) => ({ date_from: TODAY, date_to: TODAY, group: "overall", columns: [], rows: rows.map((r) => ({ source_tag: "simulated", ...r })) });
  const order = (id: number, status: string, shop: string) => ({
    id, order_no: `270301-${id}`, status, shop_name: shop, order_day: TODAY, delivery_day: TODAY, dealer_id: 1, salesman_id: 1, salesman_name: "Sumon", shop_owner: "Rahim", shop_phone: null,
    route_id: 1, route_name: "R1", market_name: "Colony", ordered_qty: 10, delivered_qty: status === "delivered" ? 10 : 0, ordered_total_value: 105, delivered_total_value: status === "delivered" ? 105 : 0,
    collected_amount: null, delivery: null, returns: [], source_tag: "simulated", lines: [{ product_id: 1, product_name: "Biscuit", sku: "B", qty: 10, unit_price: 10.5, delivered_qty: null }],
  });
  const SR = { salesman_id: 7, name: "Hasan", phone: "01711000001", market: "Colony Bazar", assigned: true, checked_in: true, outside_fence: false, last_ping_at: new Date().toISOString(), lon: 91.87, lat: 24.9, accuracy: 10, source_tag: "simulated" };
  const DESKTOP: { name: string; role: Role; path: string; answer: (p: string) => unknown }[] = [
    { name: "dashboard", role: "company_user", path: "/company", answer: (p) => p.startsWith("/trade/reports") ? rep([{ day: TODAY, lifted: 12, sales: 184000, cash_in: 121000 }]) : p.startsWith("/field/reports") ? rep([{ assigned: 8, present: 7, late: 1 }]) : p === "/factory/production" ? { day: TODAY, exists: true, output_kg: 4200, wastage_pct: 8, high_wastage: false, threshold_pct: 15, source_tag: "simulated", recent_days: [] } : undefined },
    { name: "dealer", role: "dealer", path: "/dealer/orders", answer: (p) => p.endsWith("/trade/dealer/orders") ? { orders: [order(1, "placed", "Rahim Store"), order(2, "delivered", "Karim Store"), order(3, "cancelled", "Jamal Store")], return_reasons: [] } : p.endsWith("/trade/dealers/1") ? { id: 1, code: "D1", name: "Rahman", area: null, phone: null, address: null, markets: [], logins: [], source_tag: "simulated" } : p.endsWith("/trade/inbox") ? { day: TODAY, count: 0, total: 0, markets: [] } : undefined },
    { name: "field", role: "company_user", path: "/company/field/live", answer: (p) => p === "/field/live" ? { day: TODAY, demo: false, srs: [SR] } : undefined },
  ];
  for (const theme of THEMES) {
    for (const d of DESKTOP) {
      test(`demo shot ${d.name}-${theme}`, async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.addInitScript(() => localStorage.setItem("ss_lang", "en"));
        await openAs(page, d.role, d.path, (url) => d.answer(url.pathname.replace("/api", "")), theme);
        // openAs signs in without a dealer id; the dealer board needs one.
        if (d.role === "dealer") {
          await page.addInitScript(() => localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "dealer", company_id: "c", company_slug: "c", dealer_id: 1 })));
          await page.reload();
        }
        await page.waitForTimeout(1500);
        await page.screenshot({ path: `public/demo/${d.name}-${theme}.jpg`, type: "jpeg", quality: 80 });
      });
    }
  }
}
