// The dealer assigns the route, watches the team and the hours; the salesman's daily page; the company's dealer maps. Sample answers.
import { chromium } from "../../frontend/node_modules/@playwright/test/index.mjs";
const S = process.env.OUT, BASE = process.env.BASE ?? "http://localhost:3000";
const lang = process.argv[2] ?? "bn", theme = process.argv[3] ?? "light", only = process.argv[4], full = process.env.FULL === "1";
const day = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" });
const office = { name: "Rahman Traders", lon: 91.8697, lat: 24.8925 };
const names = ["Rahim Store", "Karim Store", "Ma Store", "Hazi Store", "Mollah Store"];
const order = (id, d, channel) => ({ id, order_no: `2612-${id}`, status: "placed", rest_open: false, channel, delivery_day: d, total: 1240, items: [{ name: "Potato chips", qty: 24 }, { name: "Mango juice", qty: 12 }] });
const stops = names.map((name, i) => ({ id: i + 1, no: i + 1, seq: i + 1, name, owner_name: "Abdul", phone: "01711111111", lon: 91.868 + i * 0.002, lat: 24.895 + (i % 3) * 0.002, picture: null, visit_id: null, status: null, visit_ts: null, visited: false, visited_at: null, area: null, reasons: [], promised_day: null, market: "Colony Bazar", market_id: 1,
  owed: [2400, 0, 850, 0, 0][i], orders: i === 0 ? [order(1, day(2), "shop_app")] : i === 1 ? [order(2, day(0), "salesman")] : [], missed_days: i === 3 ? 1 : 0, moved_from: i === 3 ? day(1) : null }));
const man = (id, name, more) => ({ id, name, phone: "+8801711000001", market: "Colony Bazar", state: "online", checked_in_at: `${day(0)}T03:05:00Z`, ended_at: null, last_at: new Date().toISOString(), lon: 91.8712, lat: 24.8962, accuracy: 9, heading: 40, speed: 1, source_tag: "real", seen_at: new Date().toISOString(), waiting: 0, refused: 0, shops: 5, done: 2, next_shop: "Ma Store", sold: 6400, collected: 2400, ...more });
const men = [man(1, "Rakib Hasan"), man(2, "Sumon Mia", { state: "not_started", lon: null, lat: null, checked_in_at: null, done: 0, next_shop: null, last_at: null })];
const today = { day: day(0), orders: { waiting: 4, late: 1, today: 3 }, salesmen: [{ id: 1, name: "Rakib Hasan", market: null, checked_in_at: null, ended: false, shops: 0, visited: 0 }], problems: [], money: { owed: 0, due: 0, due_shops: 0 }, stock: { tracked: false, low: [] }, returns: 0, closings: 0, new_shops: 0, plan_saved: false, plan_auto_at: null, assigned_today: false, office: true, sales: { today: 18400, week_ago: 15000, days: [1, 2, 3, 4, 5, 6, 7, 9000, 12000, 8000, 15000, 11000, 16000, 18400] } };
const sq = (x, y, r) => ({ type: "Polygon", coordinates: [[[x - r, y - r], [x + r, y - r * 0.8], [x + r * 0.9, y + r], [x - r * 0.8, y + r * 0.9], [x - r, y - r]]] });
const dealers = [["Rahman Traders", 91.87, 24.893], ["Karim & Sons", 91.90, 24.915], ["Surma Distribution", null, null]].map(([name, lon, lat], i) => ({ id: i + 1, code: `D${i + 1}`, name, area: null, active: true, lon, lat, near: lon ? null : { lon: 91.835, lat: 24.905 } }));
const markets = [["Colony Bazar", 91.876, 24.899, 1], ["Bandar Bazar", 91.868, 24.886, 1], ["Shibganj", 91.905, 24.905, 2], ["Subid Bazar", 91.835, 24.905, 3], ["Kadamtali", 91.86, 24.872, null]].map(([name, lon, lat, dealer_id], i) => ({ id: i + 1, name, lon, lat, dealer_id, shops: 12 + i, upazila: "Sylhet Sadar", district: "Sylhet", fence: i === 2 ? null : sq(lon, lat, 0.006) }));
const J = {
  "/news": { unread: 0, items: [] }, "/alerts": { unread: 0, items: [] }, "/trade/dealers/1": { id: 1, name: "Rahman Traders" },
  "/trade/dealer/today": today, "/trade/dealer/live": { at: new Date().toISOString(), no_contact_min: 15, office, salesmen: men },
  "/trade/dealer/live/1": { salesman: men[0], map: { demo: false, market: { name: "Colony Bazar", fence: null }, start: office, shops: stops, path: [] } }, "/trade/dealer/live/2": { salesman: men[1], map: { demo: false, market: { name: "Colony Bazar", fence: null }, start: office, shops: stops, path: [] } },
  "/trade/dealer/attendance": { today: day(0), salesmen: [{ id: 1, name: "Rakib Hasan", present: 2, late: 1, absent: 1, outs: 1, days: [{ day: day(0), market: "Colony Bazar", checked_in_at: `${day(0)}T03:20:00Z`, ended_at: null, status: "late", outs: [{ at: `${day(0)}T06:00:00Z`, back: `${day(0)}T06:25:00Z` }] }, { day: day(1), market: "Colony Bazar", checked_in_at: null, ended_at: null, status: "absent", outs: [] }] }] },
  "/trade/dealer/day-plan": { day: day(0), status: "suggested", auto_at: null, markets: [{ id: 1, name: "Colony Bazar", closed_days: [], haat_days: [], ready: true }], rest: [], salesmen: [{ id: 1, name: "Rakib Hasan", checked_in: false, market_id: 1, shops: stops.slice(0, 3) }, { id: 2, name: "Sumon Mia", checked_in: false, market_id: 1, shops: stops.slice(3) }] },
  "/field/sr/today": { name: "Rakib Hasan", market: "Colony Bazar", start: office.name, attendance: null, ended_at: null }, "/field/sr/routes": { day: day(0), market: { id: 1, name: "Colony Bazar" }, routes: [{ id: 1, name: "R1", shops: stops }] },
  "/field/sr/route-map": { demo: false, market: { name: "Colony Bazar", fence: null }, start: office, shops: stops, path: [] }, "/field/sr/history": { days: [] }, "/field/sr/directions": { km: 0.35, minutes: 4, kind: "road", path: [] },
  "/trade/territories": { dealers, markets, areas: [], waiting: [], history: [] },
  "/trade/dealers": dealers.map((d) => ({ ...d, phone: "+8801711000001", address: null, markets: [], logins: [], source_tag: "simulated", shops: 0 })), "/field/markets": [],
};
const pages = { home: ["dealer", "/dealer"], "home-noffice": ["dealer", "/dealer", { "/trade/dealer/today": { ...today, office: false, assigned_today: true } }], plan: ["dealer", "/dealer/plan"], team: ["dealer", "/dealer/live"], man: ["dealer", "/dealer/live?man=1"], waits: ["dealer", "/dealer/live?man=2"], attendance: ["dealer", "/dealer/attendance"], office: ["dealer", "/dealer/office"],
  daily: ["sr", "/sr/shops"], srhome: ["sr", "/sr"], srorders: ["sr", "/sr/orders"], "co-dealers": ["company_user", "/company/trade/dealers"], "co-areas": ["company_user", "/company/trade/areas"] };
const b = await chromium.launch();
for (const [n, [role, url, more]] of Object.entries(pages).filter(([n]) => !only || only.split(",").includes(n))) {
  const wide = role === "company_user" && process.env.PHONE !== "1";
  const ctx = await b.newContext({ viewport: wide ? { width: 1280, height: 900 } : { width: 360, height: 800 }, deviceScaleFactor: wide ? 1 : 1.5, permissions: ["geolocation"], geolocation: { latitude: 24.8968, longitude: 91.8757, accuracy: 12 } });
  await ctx.route("**/api/**", (r) => { const p = new URL(r.request().url()).pathname.replace("/api", ""), a = { ...J, ...more }; return r.fulfill({ json: a[p] ?? (p.startsWith("/geo") ? { type: "FeatureCollection", features: [] } : []) }); });
  await ctx.addInitScript(([l, th, who]) => { localStorage.setItem("ss_lang", l); localStorage.setItem("salesgate-theme", th); localStorage.setItem("ss_token", "t"); localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: who, company_id: "c", company_slug: "c", dealer_id: 1 })); }, [lang, theme, role]);
  const p = await ctx.newPage(); p.on("pageerror", (e) => console.log(n, "ERROR", e.message.slice(0, 200)));
  await p.goto(BASE + url); await p.waitForTimeout(role === "company_user" || /live|shops|plan|office/.test(url) ? 3500 : 1000);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (over > 0) console.log(n, "too wide by", over);
  await p.screenshot({ path: `${S}/shots/${n}.png`, fullPage: full });
  await ctx.close();
}
await b.close();
