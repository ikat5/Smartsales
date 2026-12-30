import { bdt, longDate, num, pct, stamp } from "./format";

export type DataColumn = { key: string; label: string; kind: "text" | "number" | "money" | "pct" | "date"; sortable: boolean };
export type DataRow = Record<string, unknown> & { source_tag: string };
export type DataPage = { columns: DataColumn[]; rows: DataRow[]; total: number; limit: number; offset: number };
export type TableName = "products" | "shops" | "dealers" | "salesmen" | "lines" | "visits" | "stock" | "weather" | "forecasts" | "calendar" | "events" | "weekly" | "area-weekly";

export type DataFilters = Partial<Record<"date_from" | "date_to" | "product_id" | "sku" | "shop_id" | "dealer_id" | "salesman_id" | "district" | "upazila" | "union" | "locality" | "shop_type" | "tier" | "status" | "channel" | "issue" | "order_id", string>>;
export type Area = { district_id: string | null; district: string | null; upazila_id: string; upazila: string; union_id: string; union: string; locality: string | null };
type Named = { id: number; name: string };
export type DataOptions = { areas: Area[]; shop_types: string[]; tiers: string[]; dealers: Named[]; salesmen: Named[]; shops: Named[]; products: (Named & { sku: string })[] };

export const PAGE_SIZE = 50;

/** The address of a table. Empty filters are left out. A file holds all rows, so it has no page. */
export function tablePath(name: TableName, f: DataFilters, o: { q?: string; sort?: string; desc?: boolean; offset?: number; limit?: number; format?: "csv" | "xlsx" } = {}): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
  if (o.q?.trim()) p.set("q", o.q.trim());
  if (o.sort) { p.set("sort", o.sort); p.set("desc", String(o.desc ?? true)); }
  if (o.format) p.set("format", o.format);
  else { p.set("limit", String(o.limit ?? PAGE_SIZE)); if (o.offset) p.set("offset", String(o.offset)); }
  return `/data/table/${name}?${p}`;
}

export function withFilters(path: string, f: DataFilters): string {
  const p = new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => !!e[1])).toString();
  return p ? `${path}?${p}` : path;
}

/** Choosing a district empties the upazila below it, and so on, or the two would never match. */
export function change(f: DataFilters, key: keyof DataFilters, value: string): DataFilters {
  const below: Partial<Record<keyof DataFilters, (keyof DataFilters)[]>> = { district: ["upazila", "union", "locality"], upazila: ["union", "locality"], union: ["locality"] };
  const next = { ...f, [key]: value || undefined };
  for (const k of below[key] ?? []) delete next[k];
  return next;
}

/** The choices of one area filter, limited by the wider areas already chosen; each once, by name. */
export function areaChoices(areas: Area[], f: DataFilters, level: "district" | "upazila" | "union" | "locality"): { value: string; label: string }[] {
  const fits = areas.filter((a) => (level === "district" || !f.district || a.district_id === f.district) && (level === "district" || level === "upazila" || !f.upazila || a.upazila_id === f.upazila) && (level !== "locality" || !f.union || a.union_id === f.union));
  const pairs = fits.map((a) => (level === "locality" ? [a.locality, a.locality] : level === "union" ? [a.union_id, a.union] : level === "upazila" ? [a.upazila_id, a.upazila] : [a.district_id, a.district]));
  return [...new Map(pairs.filter((p): p is [string, string] => !!p[0]).map(([v, l]) => [v, l ?? v]))].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

const WORDS: Record<string, string> = {
  requested: "Waiting for the dealer", placed: "Accepted", delivered: "Delivered", part_delivered: "Partly delivered", cancelled: "Cancelled", shop_app: "Shop owner", salesman: "Salesman", dealer: "Dealer",
  moved: "Delivery day moved", failed: "Failed", rest_closed: "Rest closed", return: "Goods given back", late: "Copied later", waiting: "Waiting", done: "Done",
  seen: "Seen", missing: "Missing", "too new": "Too new", order: "Order", "no order": "No order", "all refused": "All refused", urban: "Urban", rural: "Rural", "on sale": "On sale", stopped: "No longer sold",
  summer: "Summer", rainy: "Rainy season", autumn: "Autumn", late_autumn: "Late autumn", winter: "Winter", spring: "Spring", monsoon: "Monsoon",
};
export const words = (s: string) => WORDS[s] ?? s.replaceAll("_", " ");
/** Text columns whose values are codes of ours, not names people wrote. */
const CODED = new Set(["status", "channel", "kind", "season", "climate", "reason", "verdict", "state", "result", "urban_rural"]);

/** WMO weather interpretation codes, in the groups the weather service documents. */
export function sky(code: number | null | undefined): string {
  if (code == null) return "–";
  const c = Math.round(code);
  return c === 0 ? "Clear" : c <= 3 ? "Clouds" : c <= 48 ? "Fog" : c <= 57 ? "Drizzle" : c <= 67 ? "Rain" : c <= 77 ? "Snow" : c <= 82 ? "Showers" : c <= 86 ? "Snow showers" : "Thunderstorm";
}

const isTime = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v);

export function dataCell(c: DataColumn, v: unknown): string {
  if (v == null || v === "") return "–";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (c.key === "weather_code") return sky(Number(v));
  if (isTime(v)) return stamp(v);
  if (c.kind === "date") return longDate(String(v));
  if (c.kind === "money") return bdt(Number(v));
  if (c.kind === "pct") return pct(Number(v));
  if (c.kind === "number") return ["lat", "lon"].includes(c.key) ? Number(v).toFixed(5) : num(Number(v), 2);
  return CODED.has(c.key) ? words(String(v)) : String(v);
}

/** Taka of a quantity: "ordered" has "ordered_value" beside it. */
export const valueOf = (key: string, r: DataRow) => (r[`${key}_value`] == null ? null : bdt(Number(r[`${key}_value`])));

/** The columns on the screen. The short list first; everything with `all`. A taka column is left out where the quantity already shows it. */
export function shownColumns(columns: DataColumn[], main: string[] | undefined, all: boolean): DataColumn[] {
  const keys = new Set(columns.map((c) => c.key));
  if (all || !main) return columns.filter((c) => !(c.key.endsWith("_value") && keys.has(c.key.slice(0, -6))));
  return main.map((k) => columns.find((c) => c.key === k)).filter((c): c is DataColumn => !!c);
}

export const pageText = (p: Pick<DataPage, "total" | "offset"> & { rows: unknown[] }) => (p.rows.length ? `${num(p.offset + 1)}–${num(p.offset + p.rows.length)} of ${num(p.total)}` : "No rows");

export const MAIN: Record<TableName, string[]> = {
  products: ["name", "sku", "category", "ordered", "delivered", "returned", "cancelled", "orders", "shops", "dealers", "avg_order_qty", "avg_price", "stock", "stockout_days", "status"],
  shops: ["name", "shop_type", "tier", "upazila", "union", "dealer", "ordered", "delivered", "returned", "cancelled", "orders", "products", "last_order"],
  dealers: ["name", "area", "received", "ordered", "delivered", "returned", "stock", "products_out", "stockout_days", "orders", "shops", "products"],
  salesmen: ["name", "dealer", "assigned_shops", "visits", "no_order_visits", "orders", "ordered", "delivered", "areas", "last_visit"],
  lines: ["order_day", "order_no", "shop_name", "product", "ordered", "approved", "delivered", "refused", "cancelled", "open_qty", "unit_price", "status", "channel", "dealer", "salesman", "dealer_stock"],
  visits: ["visit_ts", "salesman", "shop", "result", "order_no", "reason", "minutes", "days_since", "upazila", "distance_m", "verdict"],
  stock: ["day", "dealer", "product", "opening", "received", "delivered", "closing", "last_day", "days_out"],
  weather: ["day", "upazila", "state", "tavg_c", "tmin_c", "tmax_c", "rain_mm", "humidity_pct", "wind_kmh", "cloud_pct", "weather_code", "orders", "ordered"],
  forecasts: ["day", "issued_at", "upazila", "tavg_c", "tmin_c", "tmax_c", "rain_mm", "humidity_pct", "wind_kmh", "weather_code", "uv_index"],
  calendar: ["day", "weekday", "weekend", "iso_week", "bengali", "season", "climate", "ramadan", "eid", "durga_puja", "pohela_boishakh", "holiday", "company_holiday", "confirmed"],
  events: ["at", "kind", "order_no", "shop", "status", "tries", "repeats", "error", "next_at", "done_at"],
  weekly: ["week_start", "shop", "product", "ordered", "delivered", "orders", "stockout_days", "visits", "avg_price", "discount_pct", "tavg_c", "rain_mm", "season", "ramadan_days", "eid_days"],
  "area-weekly": ["week_start", "upazila", "product", "ordered", "delivered", "returned", "orders", "shops_ordered", "tavg_c", "rain_mm", "season", "ramadan_days", "eid_days"],
};
