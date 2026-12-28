// Pictures of the visit page before Start work, the salesman's orders, and the company's Remove buttons. Same arguments as the others.
import { chromium } from "../../frontend/node_modules/@playwright/test/index.mjs";
const S = process.env.OUT, lang = process.argv[2] ?? "bn", theme = process.argv[3] ?? "light", only = process.argv[4];
const day = "2026-12-28", order = (id, status, shop) => ({ id, order_no: `261228-${id}`, status, total: 300, rest_open: false, channel: id === 2 ? "salesman" : "shop_app", delivery_day: day, items: [], shop_id: id, shop, market: "Zindabazar" });
const stop = { id: 1, no: 1, seq: 1, name: "Rahim Store", owner_name: "Rahim", address: "Station Road", phone: null, lon: 91.8687, lat: 24.8948, visit_id: null, status: null, owed: 500, orders: [order(1, "placed")] };
const row = (id, name, more) => ({ id, name, source_tag: "simulated", ...more });
const shops = [row(1, "Karim Store", { kind: "shop", owner_name: "Karim", login: "karim@example.com", market: "Shah Poran Bazar", dealer: "Rafik" }), row(2, "Rahim Store", { kind: "shop", owner_name: "Rahim", login: "rahim@example.com", market: "Zindabazar", dealer: "Sofik" }), row(3, "Test", { kind: "request", owner_name: "Test", login: "test@example.com", market: null, dealer: null })];
const dealers = [row(1, "Rafik", { code: "D1", area: "Shah Poran", phone: null, address: null, markets: [], logins: ["rafik@example.com"] }), row(2, "Sofik", { code: "D2", area: "Zindabazar", phone: null, address: null, markets: [], logins: [] })];
const J = {
  "/field/sr/today": { name: "Taki", market: "Zindabazar", attendance: null, ended_at: null }, "/field/sr/routes": { day, market: { id: 1, name: "Zindabazar" }, routes: [{ id: 1, name: "R1", shops: [stop] }] },
  "/field/sr/route-map": { demo: false, market: null, shops: [], path: [] }, "/field/sr/open-orders": [order(1, "placed", "Rahim Store"), order(2, "requested", "Karim Store"), order(3, "placed", "Ma Store")],
  "/trade/people/shops": shops, "/trade/dealers": dealers, "/trade/territories": { dealers: dealers.map((d) => ({ ...d, active: true, lon: null, lat: null, near: null })), markets: [], areas: [], waiting: [], history: [] },
  "/field/salesmen": [row(1, "Saki", { ext_id: "S1", phone: null, dealer_id: 1, has_login: true }), row(2, "Taki", { ext_id: "S2", phone: null, dealer_id: 2, has_login: true })],
  "/trade/people/dealer/1": { name: "Rafik", effects: ["The login stops working at once.", "1 open order is cancelled.", "1 salesman and 1 market have no dealer until you choose another one.", "Past orders, money and visits stay in the reports."] },
};
const pages = { "p-visit": ["sr", "/sr/shops/visit?shop=1"], "p-orders": ["sr", "/sr/orders"], "p-shops": ["company_user", "/company/trade/shops"], "p-dealers": ["company_user", "/company/trade/dealers"], "p-salesmen": ["company_user", "/company/field/salesmen"], "p-remove": ["company_user", "/company/trade/dealers"] };
const b = await chromium.launch();
await Promise.all(Object.entries(pages).filter(([n]) => !only || only.split(",").includes(n)).flatMap(([n, [role, u]]) => (role === "sr" ? [360] : [360, 1280]).map(async (width) => {
  const ctx = await b.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: width === 360 ? 1.5 : 1, permissions: ["geolocation"], geolocation: { latitude: 24.8948, longitude: 91.8687, accuracy: 12 } });
  await ctx.route("**/api/**", (r) => { const p = new URL(r.request().url()).pathname.replace("/api", ""); return r.fulfill(p in J ? { json: J[p] } : { status: 404, json: { detail: "Not in the pictures" } }); });
  await ctx.addInitScript(([l, th, ro]) => { localStorage.setItem("ss_lang", l); localStorage.setItem("salesgate-theme", th); localStorage.setItem("ss_token", "t"); localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: ro, company_id: "c", company_slug: "try", company_name: "Try", is_demo: false, has_sales: true, salesman_id: 1, dealer_id: null, shop_id: null })); }, [lang, theme, role]);
  const p = await ctx.newPage(); p.on("pageerror", (e) => console.log(n, "ERROR", e.message.slice(0, 200)));
  await p.goto((process.env.BASE ?? "http://localhost:3000") + u); await p.waitForTimeout(3500);
  if (n === "p-remove") { await p.getByTestId("remove-dealer-1").click(); await p.waitForTimeout(500); }
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) console.log(n, width, "too wide by", wide);
  await p.screenshot({ path: `${S}/shots/${n}${width === 360 ? "" : "-wide"}.png`, fullPage: role !== "sr" && n !== "p-remove" });
})));
await b.close();
