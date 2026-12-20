// One salesman's day (GET /field/day-routes/{id}): status words, colours, cards and map lines.
import { num } from "./format";
import { MARK, card, circle, dist, fc, lineFeature, markFor, type Dealer, type Leg, type MarkPalette } from "./supply";
import { hhmm } from "./tracking";
import type { Status } from "./status";
import type { Theme } from "./theme";

export type DayStatus = "verified" | "visited" | "outside_location" | "entered" | "skipped" | "missed" | "pending" | "other_route";
export type DayShop = {
  shop_id: number; name: string; address: string | null; area: string | null; upazila: string | null; lon: number; lat: number; route: string | null; on_market: boolean; plan_no: number | null; visit_no: number | null; status: DayStatus;
  arrived: string | null; left: string | null; minutes: number | null; visit_distance_m: number | null; visit_point: [number, number] | null; entered_at: string | null; exited_at: string | null; source_tag: string | null;
  planned_leg: (Leg & { minutes: number }) | null; from_previous_km: number | null; from_dealer_km: number | null; from_salesman_km: number | null;
};
export type DayRoute = {
  day: string; today: string; salesman: { id: number; ext_id: string; name: string | null; phone: string | null; source_tag: string };
  dealer: (Omit<Dealer, "factory_leg"> & { assigned_shops: number; from_salesman_km: number | null }) | null;
  market: { id: number; name: string; fence: GeoJSON.Geometry | null; fence_source: string | null } | null; radius_m: number; shops: DayShop[]; counts: Partial<Record<DayStatus, number>>;
  planned: { order: number[]; km: number; kind: string; travel_min: number; visit_min: number; tag: string; legs: (Leg & { to: number; minutes: number })[] };
  actual: { order: number[]; km: number | null; in_order: boolean; tag: string | null; path: { ts: string; lon: number; lat: number; source_tag: string }[]; visit_path?: number[][] };
  live: { ts: string; lon: number; lat: number } | null; visited: number; assigned: number;
};
export type DayList = { today: string; salesmen: { id: number; ext_id: string; name: string | null; source_tag: string; days: string[]; default_day: string }[] };

export const DAY_STATUS: Record<DayStatus, { label: string; color: string; pill: Status | null; means: string }> = {
  verified: { label: "Visited, verified", color: MARK.visited, pill: "good", means: "the visit started inside the shop's radius" },
  visited: { label: "Visited, not verified", color: MARK.visited, pill: "good", means: "the visit has no location" },
  entered: { label: "Entered, no visit recorded", color: MARK.pending, pill: "watch", means: "a location point is inside the radius, but no visit was started" },
  pending: { label: "Not visited yet", color: MARK.pending, pill: "watch", means: "still to do" },
  outside_location: { label: "Visit failed the location check", color: MARK.missed, pill: "problem", means: "the visit started outside the shop's radius" },
  skipped: { label: "Skipped", color: MARK.missed, pill: "problem", means: "a later shop was visited, this one was not" },
  missed: { label: "Missed", color: MARK.missed, pill: "problem", means: "the day ended without a visit" },
  other_route: { label: "Assigned, on another route", color: MARK.other, pill: null, means: "not on the route worked this day" },
};

const STATUS_MARK: Record<DayStatus, keyof MarkPalette> = {
  verified: "visited", visited: "visited", entered: "pending", pending: "pending",
  outside_location: "missed", skipped: "missed", missed: "missed", other_route: "other",
};
const statusColor = (status: DayStatus, t: Theme) => markFor(t)[STATUS_MARK[status]];

export function dayShopCard(s: DayShop, d: Pick<DayRoute, "dealer" | "radius_m" | "day">, t: Theme = "light"): string {
  const st = DAY_STATUS[s.status];
  return card({
    title: s.name, kind: "Shop", color: statusColor(s.status, t), tag: s.source_tag,
    rows: [
      ["Address", s.address ?? ([s.area, s.upazila].filter(Boolean).join(", ") || null)], ["Area", s.area], ["Assigned dealer", s.on_market ? (d.dealer?.name ?? "none") : "not in this market"], ["Status", st.label], ["Planned stop", s.plan_no],
      ["Visit date", s.arrived && d.day], ["Arrival", s.arrived && hhmm(s.arrived)], ["Departure", s.arrived && (s.left ? hhmm(s.left) : "not recorded")], ["Time in the shop", s.minutes != null && `${num(s.minutes)} min`],
      ["From the point before", dist(s.from_previous_km)], ["From the planned stop before", !s.arrived && s.planned_leg && dist(s.planned_leg.km, s.planned_leg.kind)], ["From the dealer", dist(s.from_dealer_km)], ["From the salesman now", dist(s.from_salesman_km)],
      ["Geofence", `${num(d.radius_m)} m around the shop`], ["First point inside", s.entered_at && hhmm(s.entered_at)], ["Last point inside", s.exited_at && hhmm(s.exited_at)],
      ["Visit started", s.visit_distance_m != null && `${num(s.visit_distance_m)} m from the shop`],
    ],
    note: `${st.label}: ${st.means}.`,
  });
}

export const dayDealerCard = (d: NonNullable<DayRoute["dealer"]>, salesman: string, t: Theme = "light") => card({
  title: d.name, kind: `Supplying dealer ${d.code}`, color: markFor(t).dealer, tag: d.source_tag, note: d.location_note,
  rows: [["Address", d.address ?? "not stored"], ["Area", d.area], ["Upazila", d.upazila], ["Salesman", salesman], ["Shops of this salesman", num(d.assigned_shops)], ["From the salesman now", dist(d.from_salesman_km)]],
});

/** The planned line, dealer first, then the shops in plan order: stored roads where there are any, else straight. */
export function plannedLine(d: Pick<DayRoute, "dealer" | "shops" | "planned">): GeoJSON.FeatureCollection {
  const at = new Map(d.shops.map((s) => [s.shop_id, [s.lon, s.lat]]));
  const legs = new Map(d.planned.legs.map((l) => [l.to, l]));
  const line: number[][] = d.dealer?.lon != null && d.dealer.lat != null ? [[d.dealer.lon, d.dealer.lat]] : [];
  for (const id of d.planned.order) line.push(...(legs.get(id)?.path ?? (at.has(id) ? [at.get(id)!] : [])));
  return fc(line.length > 1 ? [lineFeature(line)] : []);
}

/** The visited shops in the order of their visit times, along the stored roads (straight where none), for a day with no plan and no GPS. */
export function visitLine(d: Pick<DayRoute, "shops" | "actual">): GeoJSON.FeatureCollection {
  if ((d.actual.visit_path?.length ?? 0) > 1) return fc([lineFeature(d.actual.visit_path!)]);
  const at = new Map(d.shops.map((s) => [s.shop_id, [s.lon, s.lat]]));
  const line = d.actual.order.flatMap((id) => (at.has(id) ? [at.get(id)!] : []));
  return fc(line.length > 1 ? [lineFeature(line)] : []);
}

export const dayShopFeatures = (shops: DayShop[], by: "plan_no" | "visit_no", t: Theme = "light") => fc(shops.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { id: s.shop_id, name: s.name, n: s[by] ? String(s[by]) : "", c: statusColor(s.status, t) } })));
export const geofences = (d: Pick<DayRoute, "shops" | "radius_m">, t: Theme = "light") => fc(d.shops.map((s) => circle(s.lon, s.lat, d.radius_m, { c: statusColor(s.status, t) })));

/** Legend rows for the statuses that are on the map, worst last. */
export const dayLegend = (counts: DayRoute["counts"], t: Theme = "light") => (Object.keys(DAY_STATUS) as DayStatus[]).filter((k) => counts[k]).map((k) => ({ color: statusColor(k, t), label: `${DAY_STATUS[k].label} (${counts[k]})` }));
