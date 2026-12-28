import { chromium } from "../../frontend/node_modules/@playwright/test/index.mjs";
const ROOT = new URL("../..", import.meta.url).pathname, S = process.env.OUT;
const lang = process.argv[2] ?? "en", theme = process.argv[3] ?? "light", only = process.argv[4];
const order = (id, no, status, total) => ({ id, order_no: no, status, total, lines: [], delivery_day: "2026-12-28", ordered_total_value: total });
const P = (id, name, price, category) => ({ id, name, price, case_size: 24, category, picture: null, free: 40 });
const names = ["Rahim Store", "Karim Store", "Ma Store", "Hazi Store", "Mollah Store", "Bhai Bhai Store", "Mayer Doa Store", "Modina Store"];
const stops = names.map((name, i) => ({ id: i + 1, no: i + 1, seq: i + 1, name, owner_name: "Abdul Mollah", address: "Station Road", phone: "01711111111", lon: 91.868 + i * 0.002, lat: 24.895 + (i % 3) * 0.002, visit_id: i < 4 ? i + 20 : null, status: i < 4 ? "ordered" : null, visit_ts: i < 4 ? "2026-12-28T04:10:00Z" : null, owed: i === 4 ? 3200 : 0, orders: i === 4 ? [order(9, "261227-9", "placed", 1500)] : [], picture: null, missed_days: i === 5 ? 1 : i === 7 ? 3 : 0, moved_from: i === 5 || i === 7 ? "2026-12-27" : null, reasons: [], area: "Ward 1" }));
const J = {
  "/field/sr/today": { name: "Rakib Hasan", market: "Colony Bazar", attendance: { status: "on_time", checked_in_at: "2026-12-28T03:05:00Z", distance_m: 20 }, ended_at: null },
  "/field/sr/routes": { day: "2026-12-28", market: { id: 1, name: "Colony Bazar" }, routes: [{ id: 1, name: "R1", shops: stops }] },
  "/field/sr/route-map": { demo: false, market: { name: "Colony Bazar", fence: null }, shops: stops.map((s) => ({ ...s, visited: !!s.status, visited_at: s.visit_ts })), path: [] },
  "/field/sr/products": [P(1, "Potato chips", 20, "Snacks"), P(2, "Mango juice", 30, "Drinks"), P(3, "Chanachur", 80, "Snacks"), P(4, "Milk candy", 180, "Sweets"), P(5, "Energy biscuit", 10, "Snacks")],
  "/field/sr/shops/5/refill": { needed: 3, products: [{ product_id: 1, qty: 24, state: "due", gap_days: 7, since_days: 8, times: 5 }, { product_id: 2, qty: 12, state: "later", gap_days: 14, since_days: 5, times: 3 }] },
  "/field/sr/directions": { km: 0.35, minutes: 4, kind: "road", path: [[91.8755, 24.8965], [91.8757, 24.897], [91.876, 24.897]] },
  "/field/sr/day-end": { day: "2026-12-28", planned: 14, visited: 12, ended: null, sold: 24300, collected: 14600, missed: [{ id: 6, name: "Bhai Bhai Store", days: 1, reason: null }, { id: 8, name: "Modina Store", days: 3, reason: null }] },
};
const pages = { today: "/sr", route: "/sr/shops", arrived: "/sr/shops/visit?shop=5", order: "/sr/shops/order?visit=5&shop=5", why: "/sr/shops/order?visit=5&shop=5", collect: "/sr/collect?shop=5", dayend: "/sr/day-end", orders: "/sr/orders", me: "/sr/me" };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1.5, permissions: ["geolocation"], geolocation: { latitude: 24.8968, longitude: 91.8757, accuracy: 12 } });
await ctx.route("**/api/**", (r) => { const p = new URL(r.request().url()).pathname.replace("/api", ""); return p in J ? r.fulfill({ json: J[p] }) : r.fulfill({ json: [] }); });
await ctx.addInitScript(([l, th]) => { localStorage.setItem("ss_lang", l); localStorage.setItem("salesgate-theme", th); localStorage.setItem("ss_token", "t"); localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "sr", company_id: "c", company_slug: "c", salesman_id: 1 })); }, [lang, theme]);
await Promise.all(Object.entries(pages).filter(([n]) => !only || only.split(",").includes(n)).map(async ([n, u]) => {
  const p = await ctx.newPage(); p.on("pageerror", (e) => console.log(n, "ERROR", e.message.slice(0, 200)));
  await p.goto((process.env.BASE ?? "http://localhost:3000") + u); await p.waitForTimeout(3500);
  if (n === "why") { await p.getByTestId("ask-why").click(); await p.waitForTimeout(300); }
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) console.log(n, "too wide by", wide);
  await p.screenshot({ path: `${S}/shots/${n}.png` });
}));
await b.close();
