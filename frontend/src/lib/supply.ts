// The supply network shown on the hotspot, distribution and route maps: types, colours, map features and information cards.
import { num } from "./format";
import type { Theme } from "./theme";

/** One colour per kind of marker, the same on every map (light theme; kept for existing imports). */
export const MARK = {
  hotspot: "#dc2626", opportunity: "#ea580c", shop: "#2563eb", dealer: "#7c3aed", factory: "#111827", depot: "#64748b",
  chain: "#0f766e", visited: "#16a34a", pending: "#ea580c", missed: "#dc2626", live: "#2563eb", other: "#94a3b8",
} as const;

export const MARK_DARK = {
  hotspot: "#FF8A8A", opportunity: "#FDBA74", shop: "#93C5FD", dealer: "#C4B5FD", factory: "#F6F8FB", depot: "#9CA1B5",
  chain: "#5EEAD4", visited: "#4ADE80", pending: "#FDBA74", missed: "#FF8A8A", live: "#93C5FD", other: "#7C86A6",
} as const;

export type MarkPalette = Record<keyof typeof MARK, string>;
export const markFor = (t: Theme): MarkPalette => (t === "dark" ? MARK_DARK : MARK);

export type Leg = { km: number; kind: string; path: [number, number][] | null };
export type Depot = { name: string; kind: string; address: string; lon: number; lat: number; location_note: string };
export type Dealer = {
  id: number; code: string; name: string; area: string | null; address: string | null; phone: string | null; source_tag: string;
  lon: number | null; lat: number | null; upazila: string | null; district: string | null; location: string | null; location_note: string; shops: number; factory_leg: Leg | null;
};
export type Shop = {
  id: number; name: string; shop_type: string | null; source_tag: string; address: string | null; lon: number; lat: number; area: string | null; upazila: string | null; district: string | null;
  route: string | null; market: string | null; dealer_id: number | null; salesmen: string[]; dealer_leg: Leg | null; nearest_dealer_id: number | null; nearest_dealer_km: number | null;
};
export type Net = { factory: Depot; depots: Depot[]; dealers: Dealer[]; shops: Shop[] };
export type Supply = {
  type: "dealer_nearby" | "dealer_insufficient" | "direct_supply" | "no_dealer"; advice: string; distance_kind: string; shops_around: number; shops_served: number; around_km: number;
  dealer: { id: number; name: string; address: string | null; area: string | null; location: string | null; km: number } | null;
  source: { name: string; kind: string; address: string; km: number }; factory: { name: string; address: string; km: number };
};

export const SUPPLY_LABEL: Record<Supply["type"], string> = {
  dealer_nearby: "A dealer nearby already serves this area", dealer_insufficient: "Dealer nearby, but too few shops served",
  direct_supply: "No dealer near: factory or warehouse can supply", no_dealer: "No dealer and no warehouse near",
};

/** Uploaded text (names, addresses) must be escaped before it goes into a card's HTML. */
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "Rahman Cosmetics Store" gives "RC": shown where a photo would be, because no photos are stored. */
export const initials = (name: string) => name.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => [...w.replace(/[^\p{L}\p{N}]/gu, "")][0].toUpperCase()).join("") || "?";

/** An information card. Rows without a value are left out, never filled with a guess. Every text is escaped here. */
export function card({ title, kind, color, rows, note, tag, list }: { title: string; kind: string; color: string; rows: [string, string | number | null | undefined | false][]; note?: string | null; tag?: string | null; list?: string[] }): string {
  const body = rows.filter(([, v]) => v !== null && v !== undefined && v !== false && v !== "").map(([k, v]) => `<dt class="text-slate-500">${esc(k)}</dt><dd class="m-0 font-medium text-slate-900">${esc(v)}</dd>`).join("");
  return `<div class="font-sans text-[13px] leading-snug text-slate-800"><div class="mb-1.5 flex items-center gap-2 pr-4"><span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-semibold text-white" style="background:${color}" aria-hidden="true">${esc(initials(title))}</span><div class="min-w-0"><b class="block text-sm text-slate-900">${esc(title)}</b><span class="text-slate-500">${esc(kind)}${tag && tag !== "real" ? ` · ${esc(tag)} data` : ""}</span></div></div><dl class="m-0 grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-0.5">${body}</dl>${list?.length ? `<ul class="mb-0 mt-1.5 list-disc space-y-0.5 pl-4">${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${note ? `<p class="mb-0 mt-1.5 text-xs text-slate-500">${esc(note)}</p>` : ""}</div>`;
}

/** "3.5 km (straight line)": a distance always says how it was measured. */
export const dist = (km: number | null | undefined, kind = "straight line") => (km == null ? null : `${num(km, 1)} km (${kind})`);
const at = (...parts: (string | null | undefined)[]) => [...new Set(parts.filter(Boolean))].join(", ") || null;

export function dealerCard(d: Dealer, net: Pick<Net, "factory">, t: Theme = "light"): string {
  return card({
    title: d.name, kind: `Dealer ${d.code}`, color: markFor(t).dealer, tag: d.source_tag, note: d.location_note,
    rows: [["Address", d.address ?? "not stored"], ["Area", d.area], ["Upazila", d.upazila], ["Phone", d.phone], ["Shops served", num(d.shops)], ["Supplied by", net.factory.name], ["From the factory", d.factory_leg && dist(d.factory_leg.km, d.factory_leg.kind)]],
  });
}

export function shopCard(s: Shop, net: Net, t: Theme = "light"): string {
  const mine = net.dealers.find((d) => d.id === s.dealer_id), near = net.dealers.find((d) => d.id === s.nearest_dealer_id);
  return card({
    title: s.name, kind: s.shop_type ? `Shop, ${s.shop_type.replace("shpt_", "type ")}` : "Shop", color: markFor(t).shop, tag: s.source_tag,
    rows: [
      ["Address", s.address ?? at(s.area, s.upazila, s.district)], ["Area", s.area], ["Upazila", s.upazila],
      ["Assigned dealer", mine ? mine.name : "none yet"], ["Dealer address", mine && (mine.address ?? mine.area)], ["From this dealer", s.dealer_leg && dist(s.dealer_leg.km, s.dealer_leg.kind)],
      ["Nearest dealer", near && (near.id === mine?.id ? `${near.name} (the same)` : `${near.name}, ${dist(s.nearest_dealer_km)}`)],
      ["Salesman", s.salesmen.join(", ") || "none assigned"], ["Supply chain", mine && `${net.factory.name} → ${mine.name} → ${s.name}`],
    ],
    note: mine?.lon != null ? `Dealer position: ${mine.location_note}` : s.address ? null : "No street address is stored for this shop.",
  });
}

export const depotCard = (f: Depot, t: Theme = "light") => {
  const m = markFor(t);
  return card({ title: f.name, kind: f.kind === "factory" ? "Factory" : "Planned warehouse", color: f.kind === "factory" ? m.factory : m.depot, rows: [["Address", f.address]], note: f.location_note });
};

type Spot = { label: string; locality?: string; union_or_ward?: string; upazila: string; district?: string; potential: number; rank: number; population?: number; reasons?: string[]; supply?: Supply };
export const potentialWord = (p: number) => (p >= 80 ? "Top" : p >= 60 ? "High" : p >= 40 ? "Medium" : "Low");

export function spotCard(t: Spot, kind: "Top hotspot" | "New opportunity" | "Possible shop location", product: string, theme: Theme = "light"): string {
  const s = t.supply;
  const m = markFor(theme);
  return card({
    title: t.locality ? `Near ${t.locality}` : t.label, kind: `${kind} #${t.rank}`, color: kind === "Top hotspot" ? m.hotspot : m.opportunity, tag: "estimated",
    rows: [
      ["Union / ward", t.union_or_ward], ["Upazila", t.upazila], ["District", t.district], ["Market potential", `${potentialWord(t.potential)}, ${num(t.potential)} of 100`], ["Product", product], ["People here", t.population != null && num(t.population)],
      ["Nearest dealer", s && (s.dealer ? s.dealer.name : "none on the map")], ["Dealer address", s?.dealer && (s.dealer.address ?? s.dealer.area)], ["To the dealer", s?.dealer && dist(s.dealer.km)],
      ["Nearest factory or warehouse", s && `${s.source.name}${s.source.kind === "factory" ? "" : " (not built yet)"}`], ["Its address", s?.source.address], ["Distance", s && dist(s.source.km)],
      ["Shops around with a dealer", s && `${s.shops_served} of ${s.shops_around} within ${num(s.around_km)} km`],
    ],
    list: t.reasons, note: s?.advice,
  });
}

const point = (lon: number, lat: number, properties: Record<string, unknown>): GeoJSON.Feature => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties });
export const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
export const lineFeature = (coordinates: number[][], properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: "Feature", geometry: { type: "LineString", coordinates }, properties });
export const shopFeatures = (shops: Shop[]) => fc(shops.map((s) => point(s.lon, s.lat, { id: s.id, name: s.name })));
export const dealerFeatures = (dealers: Dealer[]) => fc(dealers.flatMap((d) => (d.lon == null || d.lat == null ? [] : [point(d.lon, d.lat, { id: d.id, name: d.name })])));
export const depotFeatures = (net: Net) => fc([net.factory, ...net.depots].map((f, i) => point(f.lon, f.lat, { i, kind: f.kind, name: f.name })));

/** The line from the factory to this dealer (and on to this shop): one unbroken line, along stored roads where there are any. */
export function chainLine(net: Net, d: Dealer, s?: Shop): [number, number][] {
  if (d.lon == null || d.lat == null) return [];
  const a = d.factory_leg?.path ?? [[net.factory.lon, net.factory.lat], [d.lon, d.lat]] as [number, number][];
  return s ? [...a, ...(s.dealer_leg?.path ?? [[d.lon, d.lat], [s.lon, s.lat]] as [number, number][])] : a;
}

/** Every leg of the given dealers and shops once; a dealer without shops is no chain yet, so it gets no line. `stage` keeps the two stages apart in the data; the map draws both in one style. */
export function chainFeatures(net: Net, dealers: Dealer[], shops: Shop[]): GeoJSON.FeatureCollection {
  const by = new Map(dealers.filter((d) => d.lon != null && d.lat != null).map((d) => [d.id, d]));
  return fc([
    ...[...by.values()].filter((d) => d.shops > 0).map((d) => lineFeature(chainLine(net, d), { stage: "factory-dealer", dealer: d.id })),
    ...shops.flatMap((s) => { const d = by.get(s.dealer_id ?? -1); return d ? [lineFeature(s.dealer_leg?.path ?? [[d.lon!, d.lat!], [s.lon, s.lat]], { stage: "dealer-shop", dealer: d.id, shop: s.id })] : []; }),
  ]);
}

type Where = { upazila?: string | null; district?: string | null };
/** District and upazila filter for anything that names them; an empty choice keeps everything. */
export const inArea = (x: Where, district: string, upazila: string) => (!district || x.district === district) && (!upazila || x.upazila === upazila);
/** Choices of the area filters: the upazilas follow the chosen district. */
export function areaOptions(rows: Where[], district: string) {
  const opt = (v: (string | null | undefined)[], all: string) => [{ value: "", label: all }, ...[...new Set(v.filter((x): x is string => !!x))].sort().map((x) => ({ value: x, label: x }))];
  return { districts: opt(rows.map((r) => r.district), "All districts"), upazilas: opt(rows.filter((r) => !district || r.district === district).map((r) => r.upazila), "All upazilas") };
}

/** Is the point inside this polygon (holes count as outside)? */
export function inGeometry(lon: number, lat: number, g: GeoJSON.Geometry | null): boolean {
  if (g?.type !== "Polygon" && g?.type !== "MultiPolygon") return false;
  let inside = false;
  for (const ring of g.type === "Polygon" ? g.coordinates : g.coordinates.flat())
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}

/** A circle of `r` metres as a polygon (good enough for a geofence on a map). */
export function circle(lon: number, lat: number, r: number, properties: Record<string, unknown> = {}): GeoJSON.Feature {
  const ring = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * Math.PI; return [lon + ((r / 111_320) * Math.cos(a)) / Math.cos((lat * Math.PI) / 180), lat + (r / 110_574) * Math.sin(a)]; });
  ring[32] = ring[0];
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [ring] }, properties };
}
