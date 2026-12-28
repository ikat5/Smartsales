// The first pages of the three apps, the daily work page, orders for a shop and past days, with sample answers.
import { chromium } from "../../frontend/node_modules/@playwright/test/index.mjs";
const S = process.env.OUT, BASE = process.env.BASE ?? "http://localhost:3000";
const lang = process.argv[2] ?? "en", theme = process.argv[3] ?? "light", only = process.argv[4], full = process.env.FULL === "1";
const day = (n) => new Date(Date.UTC(2026, 11, 28 - n)).toISOString().slice(0, 10);
const names = ["Rahim Store", "Karim Store", "Ma Store", "Hazi Store", "Mollah Store", "Bhai Bhai Store"];
const goods = [["Potato chips", 24], ["Mango juice", 12], ["Chanachur", 6], ["Milk candy", 4]].map(([name, qty]) => ({ name, qty }));
const order = (id, status, n) => ({ id, order_no: `261228-${id}`, status, rest_open: false, channel: "shop_app", delivery_day: day(0), total: 1240 * n, items: goods.slice(0, n) });
const stops = names.map((name, i) => ({ id: i + 1, no: i + 1, seq: i + 1, name, owner_name: "Abdul Mollah", phone: "01711111111", lon: 91.868 + i * 0.002, lat: 24.895 + (i % 3) * 0.002, picture: null, visit_id: i < 2 ? i + 20 : null, status: i < 2 ? "ordered" : null, visit_ts: i < 2 ? `${day(0)}T04:1${i}:00Z` : null, missed_days: i === 4 ? 1 : 0, moved_from: i === 4 ? day(1) : null, owed: i % 2 ? 0 : 2400, orders: i === 2 ? [order(31, "placed", 2)] : i === 3 ? [order(32, "requested", 4)] : [] }));
const days = Array.from({ length: 28 }, (_, i) => ({ day: day(27 - i), planned: i % 7 === 4 ? 0 : 14, visited: i % 7 === 4 ? 0 : 8 + (i * 5) % 7, orders: (i * 3) % 9, sold: i % 7 === 4 ? 0 : 6000 + ((i * 7919) % 19000), collected: 4000 + ((i * 4001) % 9000) }));
const P = (id, name, price) => ({ id, name, price, case_size: 24, category: null, picture: null, free: 40, mrp: price + 5, in_stock: true, source_tag: "simulated" });
const products = [P(1, "Potato chips", 20), P(2, "Mango juice", 30), P(3, "Chanachur", 80), P(4, "Milk candy", 180), P(5, "Energy biscuit", 10)];
const shopOrder = (id, n, status, total) => ({ id, order_no: `2612-${id}`, order_day: day(n), delivery_day: day(n - 1), status, dealer: "Rahman Traders", dealer_phone: null, own: true, total, source_tag: "simulated", lines: products.slice(0, 3).map((p) => ({ product_id: p.id, name: p.name, qty: 12, unit_price: p.price, delivered_qty: null })), events: [] });
const at = { status: "on_time", checked_in_at: `${day(0)}T03:05:00Z`, distance_m: 20 };
const J = {
  "/news": { unread: 2, items: [] },
  "/field/sr/today": { name: "Rakib Hasan", market: "Colony Bazar", attendance: at, ended_at: null },
  "/field/sr/routes": { day: day(0), market: { id: 1, name: "Colony Bazar" }, routes: [{ id: 1, name: "R1", shops: stops }] },
  "/field/sr/route-map": { demo: false, market: { name: "Colony Bazar", fence: null }, shops: stops.map((s) => ({ ...s, area: null, visited: !!s.status, visited_at: s.visit_ts })), path: [] },
  "/field/sr/directions": { km: 0.35, minutes: 4, kind: "road", path: [[91.8755, 24.8965], [91.8757, 24.897], [91.872, 24.899]] },
  "/field/sr/shops": names.map((name, i) => ({ id: i + 1, name, owner_name: "Abdul Mollah", phone: "+8801711111111", closed: false, market: i % 2 ? "Bandar Bazar" : "Colony Bazar", owed: i % 2 ? 0 : 2400, credit_limit: 5000 })),
  "/field/sr/products": products,
  "/trade/dealers/1": { id: 1, name: "Rahman Traders" },
  "/trade/dealer/today": { day: day(0), orders: { waiting: 4, late: 1, today: 9 }, salesmen: [{ id: 1, name: "Rakib Hasan", market: "Colony Bazar", checked_in_at: at.checked_in_at, visited: 6, shops: 14, ended: false }, { id: 2, name: "Sumon Mia", market: "Bandar Bazar", checked_in_at: null, visited: 0, shops: 12, ended: false }], problems: [], money: { owed: 84000, due: 24000, due_shops: 7 }, stock: { tracked: true, low: ["Potato chips"] }, returns: 1, closings: 2, new_shops: 1, messages: 3, morning: 0, receipts: 1, plan_saved: false, asks: [], doubtful: 0, sales: { today: 24300, week_ago: 21000, days: days.slice(-14).map((d) => d.sold) } },
  "/shops/me": { shop_name: "Rahim Store", owner_name: "Rahim", can_order: true, status: "approved", photos: [], timeline: [] },
  "/shops/me/orders": [shopOrder(9, 0, "placed", 3240), shopOrder(8, 6, "delivered", 2100), shopOrder(7, 12, "delivered", 4650), shopOrder(6, 20, "delivered", 1800), shopOrder(5, 27, "delivered", 2950)],
  "/shops/me/account": { owed: 2400, promised_day: null, unknown: 0, credit_limit: 5000, entries: [] },
  "/shops/me/products": products,
};
const detail = (d) => ({ day: d, visits: [{ id: 1, shop_id: 1, shop: "Rahim Store", at: `${d}T04:00:00Z`, left_at: null, productive: true, outcome: null }, { id: 2, shop_id: 2, shop: "Karim Store", at: `${d}T04:40:00Z`, left_at: null, productive: false, outcome: "no_need" }], orders: [{ id: 3, order_no: "1", shop_id: 1, shop: "Rahim Store", status: "delivered", visited: true, total: 1240, items: goods.slice(0, 2) }, { id: 4, order_no: "2", shop_id: 5, shop: "Mollah Store", status: "requested", visited: false, total: 480, items: goods.slice(2, 3) }], missed: [{ id: 6, name: "Bhai Bhai Store", reason: "rain" }] });
const pages = { "home-sr": ["sr", "/sr"], daily: ["sr", "/sr/shops"], "daily-start": ["sr", "/sr/shops", { "/field/sr/today": { ...J["/field/sr/today"], attendance: null } }], "daily-none": ["sr", "/sr/shops", { "/field/sr/today": { ...J["/field/sr/today"], market: null, attendance: null }, "/field/sr/routes": { market: null, routes: [] }, "/field/sr/route-map": { market: null, shops: [], path: [] } }],
  "order-find": ["sr", "/sr/new-order"], "order-goods": ["sr", "/sr/new-order?shop=1"], history: ["sr", "/sr/history"], "home-dealer": ["dealer", "/dealer"], "home-shop": ["shop", "/shop"], "shop-goods": ["shop", "/shop/goods"] };
const b = await chromium.launch();
for (const [n, [role, url, more]] of Object.entries(pages).filter(([n]) => !only || only.split(",").includes(n))) {
  const ctx = await b.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1.5, permissions: ["geolocation"], geolocation: { latitude: 24.8968, longitude: 91.8757, accuracy: 12 } });
  await ctx.route("**/api/**", (r) => { const u = new URL(r.request().url()), p = u.pathname.replace("/api", ""), a = { ...J, ...more }; return r.fulfill({ json: p === "/field/sr/history" ? { days: days.slice(-Number(u.searchParams.get("days"))) } : p.startsWith("/field/sr/history/") ? detail(p.slice(-10)) : a[p] ?? [] }); });
  await ctx.addInitScript(([l, th, who]) => { localStorage.setItem("ss_lang", l); localStorage.setItem("salesgate-theme", th); localStorage.setItem("ss_token", "t"); localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: who, company_id: "c", company_slug: "c", salesman_id: 1, dealer_id: 1 })); }, [lang, theme, role]);
  const p = await ctx.newPage(); p.on("pageerror", (e) => console.log(n, "ERROR", e.message.slice(0, 200)));
  await p.goto(BASE + url); await p.waitForTimeout(url === "/sr/shops" ? 2500 : 900);
  if (n === "order-goods") { await p.getByTestId("qty-more").first().click(); await p.getByTestId("qty-more").nth(1).click(); }
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) console.log(n, "too wide by", wide);
  await p.screenshot({ path: `${S}/shots/${n}.png`, fullPage: full });
  await ctx.close();
}
await b.close();
