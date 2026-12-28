import { chromium } from "../../frontend/node_modules/@playwright/test/index.mjs";
import { readFileSync } from "node:fs";
const ROOT = new URL("../..", import.meta.url).pathname, S = process.env.OUT, D = `${ROOT}/design/images/`;
const [lang = "en", theme = "light", only] = process.argv.slice(2);
const img = { "/p/chips": "chips.png", "/p/juice": "juice.png", "/p/chana": "chana.png", "/p/candy": "candy.png", "/p/bis": "bis.png", ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`/p/s${n}`, `shop-${n}.jpg`])) };
const G = [[1, "Potato chips", "chips", 20, "Snacks"], [2, "Mango juice", "juice", 30, "Drinks"], [3, "Chanachur", "chana", 80, "Snacks"], [4, "Milk candy", "candy", 180, "Sweets"], [5, "Energy biscuit", "bis", 10, "Snacks"]];
const T = "2026-12-27T10:10:00Z";
const line = (id, qty) => ({ product_id: id, name: G[id - 1][1], qty, unit_price: G[id - 1][3], delivered_qty: null });
const ev = (...s) => s.map((status, i) => ({ ts: ["2026-12-27T10:10:00Z", "2026-12-27T10:35:00Z", "2026-12-28T08:38:00Z"][i], status, actor_role: "shop", reason: null }));
const order = (id, status, lines, events, x = {}) => ({ id, order_no: `261227-${id}`, order_day: "2026-12-27", delivery_day: "2026-12-28", status, dealer: "Karim Traders", dealer_phone: "0171", own: true, total: lines.reduce((s, l) => s + l.qty * l.unit_price, 0), source_tag: "real", lines, events, ...x });
const now = order(9, "placed", [line(1, 12), line(2, 24)], ev("requested", "placed")), old = order(5, "delivered", [line(1, 24), line(3, 4)], ev("requested", "placed", "delivered"), { delivery_day: "2026-12-20" });
const e = (id, kind, day, debit, credit, method = null) => ({ id, kind, at: T, day, order_no: kind === "delivery" ? "261220-5" : null, debit, credit, method, note: null, reverses_id: null, reversed: false, salesman: null, balance: 2400, open: null });
const J = {
  "/shops/me": { shop_name: "Mollah Store", owner_name: "Abdul Mollah", phone: "+8801712345678", address: "12 Station Road", shop_type: "grocery", lon: 91.876, lat: 24.897, accuracy_m: 9, location_source: "gps", status: "approved", photos: [], due_day: null, dealer: "Karim Traders", area: "Ward 1", can_order: true, editable: false, timeline: [{ ts: T, kind: "submitted", reason: null }] },
  "/shops/join": { company: "C", shop_types: ["grocery"], max_photos: 4 },
  "/shops/me/products": G.map(([id, name, p, price, category]) => ({ id, name, category, price, mrp: null, case_size: 24, picture: `/p/${p}`, in_stock: id !== 5, source_tag: "real" })),
  "/shops/me/orders": [now, old],
  "/shops/me/orders/9/track": { order: now, salesman: { name: "Rakib Hasan", phone: "0171" }, before: 0, live: { lon: 91.8732, lat: 24.8952, at: T }, shop: { lon: 91.876, lat: 24.897 }, way: { km: 0.4, minutes: 4, kind: "road", path: [[91.8732, 24.8952], [91.8738, 24.8966], [91.876, 24.897]] } },
  "/shops/me/account": { owed: 2400, promised_day: "2026-12-31", unknown: 0, credit_limit: null, entries: [e(1, "delivery", "2026-12-24", 1900, 0), e(2, "payment", "2026-12-21", 0, 1500, "cash"), e(3, "return", "2026-12-21", 0, 200, "return"), e(4, "delivery", "2026-12-17", 2200, 0)] },
  "/shops/me/returns": { reasons: [], returns: [] }, "/shops/me/refill": { needed: 3, products: [{ product_id: 4, name: "Milk candy", qty: 6, state: "due", gap_days: 7, since_days: 8, times: 5 }] }, "/shops/me/messages": [],
};
const pages = { shome: "/shop/goods", scart: "/shop/buy?again=9", strack: "/shop/orders/track?order=9", sacc: "/shop/account", sorders: "/shop/orders", sme: "/shop/me" };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1.5 });
await ctx.route("**/api/**", (r) => { const u = new URL(r.request().url()), p = u.pathname.replace("/api", "");
  if (img[p]) return r.fulfill({ body: readFileSync(D + img[p]), contentType: p.startsWith("/p/s") ? "image/jpeg" : "image/png" });
  return r.fulfill({ json: J[p] ?? [] }); });
await ctx.addInitScript(([l, th]) => { localStorage.setItem("ss_lang", l); localStorage.setItem("salesgate-theme", th); localStorage.setItem("ss_token", "t"); localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "shop", company_id: "c", company_slug: "c" })); }, [lang, theme]);
await Promise.all(Object.entries(pages).filter(([n]) => !only || only.split(",").includes(n)).map(async ([n, u]) => {
  const p = await ctx.newPage(); p.on("pageerror", (e) => console.log(n, "ERROR", e.message.slice(0, 200)));
  await p.goto((process.env.BASE ?? "http://localhost:3000") + u); await p.waitForTimeout(4000);
  if (n === "shome") await p.getByTestId("product-row").first().getByTestId("qty-more").click();
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) console.log(n, "too wide by", wide);
  await p.screenshot({ path: `${S}/shots/${n}.png`, fullPage: ["scart"].includes(n) });
}));
await b.close();
