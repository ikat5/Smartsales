"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { MapLegend, type MapKey } from "@/components/kit/map-legend";
import { StatusPill } from "@/components/kit/status-pill";
import { MapView, arrowLayer, fitTo, popupCards, setLayer } from "@/components/MapView";
import { Num, TagBadge } from "@/components/Tag";
import { Card, Empty, ErrorBox, Loading, Notice, Select, Stat, Table, Toggle } from "@/components/ui";
import { DAY_STATUS, dayDealerCard, dayLegend, dayShopCard, dayShopFeatures, geofences, plannedLine, visitLine, type DayList, type DayRoute } from "@/lib/dayRoute";
import { longDate, num } from "@/lib/format";
import { card, dealerFeatures, dist, fc, markFor } from "@/lib/supply";
import { mapChrome } from "@/lib/mapTheme";
import { useTheme } from "@/lib/theme";
import { hhmm, pathLine } from "@/lib/tracking";
import type { useApi as UseApi } from "@/lib/useApi";
import { useApi } from "@/lib/useApi";

type Mode = "plan" | "actual" | "both";
const hours = (min: number) => `${Math.floor(min / 60)} h ${Math.round(min % 60)} min`;

/** One salesman's day: the supplying dealer, the assigned shops with their visit status, the planned and the recorded route. */
export function SalesmanDay({ list }: { list: ReturnType<typeof UseApi<DayList>> }) {
  const people = list.data?.salesmen;
  const [id, setId] = useState(0);
  const [dayPick, setDay] = useState("");
  const [mode, setMode] = useState<Mode>("both");
  const [only, setOnly] = useState("");
  const [map, setMap] = useState<MLMap | null>(null);
  const sr = people?.find((p) => p.id === id) ?? people?.find((p) => p.days.length) ?? people?.[0];
  const day = sr ? (sr.days.includes(dayPick) ? dayPick : sr.default_day) : "";
  const { data: d, error, reload } = useApi<DayRoute>(sr ? `/field/day-routes/${sr.id}?day=${day}` : null);
  const theme = useTheme(), mark = markFor(theme), chrome = mapChrome(theme);
  const walked = theme === "dark" ? mark.live : "#1d4ed8"; // the recorded path: its own blue in light, a lighter one on navy
  const hasGps = !!d?.actual.path.length;
  const shown = hasGps ? mode : "plan";
  const byVisits = !!d && !hasGps && !d.planned.order.length && d.actual.order.length > 0; // no plan, no GPS: show the order of the visits
  const shops = d?.shops.filter((s) => !only || s.status === only);

  useEffect(() => {
    if (!d || d.day !== d.today) return; // only today changes
    const t = setInterval(reload, 60_000);
    return () => clearInterval(t);
  }, [d, reload]);

  useEffect(() => {
    if (!map || !d || !shops) return;
    const actual = shown === "actual";
    setLayer(map, "market", fc(d.market?.fence ? [{ type: "Feature", geometry: d.market.fence, properties: {} }] : []), [{ id: "market-l", type: "line", paint: { "line-color": mark.depot, "line-width": 1.5, "line-dasharray": [3, 2] } }]);
    setLayer(map, "fences", geofences({ shops, radius_m: d.radius_m }, theme), [
      { id: "fences-f", type: "fill", paint: { "fill-color": ["get", "c"], "fill-opacity": 0.12 } }, { id: "fences-l", type: "line", paint: { "line-color": ["get", "c"], "line-width": 1 } },
    ]);
    setLayer(map, "planned", actual ? fc([]) : byVisits ? visitLine(d) : plannedLine(d), [{ id: "planned-l", type: "line", layout: { "line-join": "round" }, paint: { "line-color": mark.chain, "line-width": 3, "line-dasharray": [2, 1.5] } }, arrowLayer("planned-a", mark.chain)]);
    setLayer(map, "gps", shown === "plan" ? fc([]) : pathLine(d.actual.path), [{ id: "gps-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": walked, "line-width": 3.5 } }, arrowLayer("gps-a", walked)]);
    setLayer(map, "starts", fc(actual || shown === "both" ? shops.flatMap((s) => (s.status === "outside_location" && s.visit_point ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: s.visit_point }, properties: { name: s.name, m: s.visit_distance_m } }] : [])) : []),
      [{ id: "starts-c", type: "circle", paint: { "circle-radius": 5, "circle-color": chrome.halo, "circle-stroke-color": mark.missed, "circle-stroke-width": 2.5 } }]);
    setLayer(map, "day-shops", dayShopFeatures(shops, actual || byVisits ? "visit_no" : "plan_no", theme), [
      { id: "day-shops-c", type: "circle", paint: { "circle-radius": 10, "circle-color": ["get", "c"], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } },
      { id: "day-shops-n", type: "symbol", layout: { "text-field": ["get", "n"], "text-size": 11, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true }, paint: { "text-color": chrome.markerStroke } },
      { id: "day-shops-t", type: "symbol", minzoom: 12, layout: { "text-field": ["get", "name"], "text-size": 11, "text-font": ["Noto Sans Regular"], "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": 1.2 }, paint: { "text-color": chrome.label, "text-halo-color": chrome.halo, "text-halo-width": 1.5 } },
    ]);
    setLayer(map, "day-dealer", dealerFeatures(d.dealer ? [{ ...d.dealer, factory_leg: null }] : []), [
      { id: "day-dealer-c", type: "circle", paint: { "circle-radius": 12, "circle-color": mark.dealer, "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 3 } },
      { id: "day-dealer-t", type: "symbol", layout: { "text-field": ["get", "name"], "text-size": 13, "text-font": ["Noto Sans Regular"], "text-offset": [0, 1.7] }, paint: { "text-color": mark.dealer, "text-halo-color": chrome.halo, "text-halo-width": 2 } },
    ]);
    setLayer(map, "now", fc(d.live ? [{ type: "Feature", geometry: { type: "Point", coordinates: [d.live.lon, d.live.lat] }, properties: {} }] : []), [{ id: "now-c", type: "circle", paint: { "circle-radius": 9, "circle-color": mark.live, "circle-stroke-color": "#bfdbfe", "circle-stroke-width": 6 } }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shops` follows d and only
  }, [map, d, shown, only, theme]);

  const key = d && `${d.salesman.id}-${d.day}`, fitted = useRef<string | null>(null);
  useEffect(() => {
    if (!map || !d || !key || fitted.current === key) return; // fit once per choice: the refresh must not fight the user
    fitted.current = key;
    fitTo(map, [...d.shops.map((s) => [s.lon, s.lat]), ...(d.dealer?.lon == null ? [] : [[d.dealer.lon, d.dealer.lat]])] as [number, number][]);
  }, [map, d, key]);

  const name = sr?.name ?? sr?.ext_id ?? "";
  const cards = useRef<Parameters<typeof popupCards>[1]>(() => ({}));
  cards.current = () => ({
    "now-c": () => (d?.live ? card({ title: name, kind: "Salesman, last known place", color: mark.live, tag: d.actual.tag, rows: [["Time", hhmm(d.live.ts)]] }) : null),
    "day-shops-c": (p) => { const s = d?.shops.find((x) => x.shop_id === p.id); return s && d ? dayShopCard(s, d, theme) : null; },
    "day-dealer-c": () => (d?.dealer ? dayDealerCard(d.dealer, name, theme) : null),
    "starts-c": (p) => card({ title: String(p.name), kind: "Where the visit was started", color: mark.missed, rows: [["From the shop", `${num(Number(p.m))} m`]] }),
  });
  const onReady = useCallback((m: MLMap) => { fitted.current = null; setMap(m); popupCards(m, () => cards.current()); }, []);

  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  if (!people) return <Loading what="Loading salesmen" />;
  if (!sr) return <Empty title="No salesman yet">Add a salesman and assign a market on the <Link className="underline" href="/company/field/salesmen">Salesmen page</Link>.</Empty>;
  const legend: MapKey[] = d ? [...(d.dealer?.lon != null ? [{ color: mark.dealer, label: "Supplying dealer" }] : []), ...dayLegend(d.counts, theme), ...(shown !== "actual" ? [{ color: mark.chain, label: byVisits ? "Order of the visits (straight lines, not the real path)" : "Planned route", dashed: true }] : []), ...(shown !== "plan" ? [{ color: walked, label: d.actual.tag === "simulated" ? "Recorded route (simulated demo GPS)" : "Recorded GPS route", shape: "line" as const }] : []),
    ...(d.live ? [{ color: mark.live, label: `Salesman now (${hhmm(d.live.ts)})` }] : []), { color: "rgba(100,116,139,.35)", label: `Geofence, ${num(d.radius_m)} m around each shop`, shape: "area" as const }, ...(d.market?.fence ? [{ color: mark.depot, label: "Market border", dashed: true }] : [])] : [];
  return (
    <>
      <Card>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]">
          <Select label="Salesman" value={sr.id} onChange={(v) => { setId(v); setDay(""); setOnly(""); }} options={people.map((p) => ({ value: p.id, label: `${p.name ?? p.ext_id}${p.days.length ? "" : " (no market assigned)"}` }))} testId="day-salesman" />
          <Select label="Day" value={day} onChange={(v) => { setDay(v); setOnly(""); }} options={(sr.days.length ? sr.days : [day]).map((x) => ({ value: x, label: `${longDate(x)}${x === list.data?.today ? " (today)" : ""}` }))} testId="day-day" />
          <Select label="Visit status" value={only} onChange={setOnly} options={[{ value: "", label: "All shops" }, ...(Object.keys(d?.counts ?? {}) as (keyof typeof DAY_STATUS)[]).map((k) => ({ value: k as string, label: `${DAY_STATUS[k].label} (${d?.counts[k]})` }))]} testId="day-status" />
          <div><div className="mb-1 text-sm font-medium text-slate-700">Route on the map</div><Toggle label="Route on the map" value={shown} onChange={setMode} options={hasGps ? [{ value: "plan", label: "Planned" }, { value: "actual", label: "Recorded" }, { value: "both", label: "Both" }] : [{ value: "plan", label: "Planned" }]} testId="day-mode" /></div>
        </div>
      </Card>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!d && !error && <Loading what="Loading the day" />}
      {d && (
        <>
          {d.actual.tag === "simulated" && <Notice kind="warn"><b>Simulated demo data.</b> The location points and visits of this day were made by the demo data generator. No real person was tracked.</Notice>}
          {!d.market && <Notice>No market is assigned to {name} on this day, so there is no planned route{byVisits ? "; the map joins the shops in the order they were visited" : ""}. <Link className="underline" href="/company/field/salesmen">Assign a market</Link>, or upload <code>markets</code>, <code>route_shops</code> and <code>sr_assignments</code> on the <Link className="underline" href="/company/upload">Data page</Link>.</Notice>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="day-cards">
            <Stat label="Supplying dealer" value={<span className="text-lg">{d.dealer?.name ?? "None"}</span>} sub={d.dealer ? (d.dealer.address ?? d.dealer.area ?? "no address stored") : d.market ? `The market ${d.market.name} has no dealer` : "No market on this day"} />
            <Stat label="Shops visited" value={d.planned.order.length ? `${d.visited} of ${d.planned.order.length}` : num(d.visited)} sub={`${d.assigned} shops assigned in ${d.market?.name ?? "no market"}`} />
            <Stat label="Planned route" value={d.planned.order.length ? <Num tag="estimated" source={`${d.planned.kind}; travel at the set field speed`}>{num(d.planned.km, 1)} km</Num> : "No plan"} sub={!d.planned.order.length ? "No route is planned for this day" : `${d.planned.kind} distance. About ${hours(d.planned.travel_min)} travel and ${hours(d.planned.visit_min)} in shops`} />
            <Stat label="Recorded distance" value={d.actual.km == null ? "no GPS" : <Num tag={d.actual.tag} source="Sum of the distances between the recorded location points">{num(d.actual.km, 1)} km</Num>} sub={d.actual.km == null ? "No location points on this day" : d.actual.in_order ? "Shops visited in the planned order" : "Shops visited in another order"} />
          </div>
          <Card title={`${name}, ${longDate(d.day)}`} aside={d.dealer ? `${d.dealer.name} → ${d.planned.order.length} shops` : undefined}>
            <MapView onReady={onReady} className="h-[480px]" label="Map of the salesman's dealer, shops and route. The same facts are in the table below" />
            <MapLegend title="Map key" items={legend} />
            <p className="mt-1 text-xs text-slate-500">Numbers show the {shown === "actual" || byVisits ? "order of the recorded visits" : "planned order"}. Point at or tap a marker for times and distances. {hasGps ? "" : "No location points are stored for this day. "}{d.dealer?.location_note ? `Dealer: ${d.dealer.location_note}` : ""}</p>
          </Card>
          <Card title="Shops of the day" aside="Times are recorded visits. A dash means nothing was recorded">
            {shops!.length ? <Table testId="day-table" head={["Plan", "Visit", "Shop", "Status", "Arrival", "Departure", "In the shop", "From the point before", "From the dealer", "Location check"]}
              rows={shops!.map((s) => {
                const st = DAY_STATUS[s.status];
                return [s.plan_no ?? "–", s.visit_no ?? "–", <span key="n"><b>{s.name}</b><div className="text-xs text-slate-500">{[s.area, s.upazila].filter(Boolean).join(", ")}</div></span>, st.pill ? <StatusPill key="s" status={st.pill} label={st.label} /> : <span key="s" className="text-slate-600">{st.label}</span>,
                  s.arrived ? <span key="a" className="whitespace-nowrap">{hhmm(s.arrived)}<TagBadge tag={s.source_tag} /></span> : "–", s.left ? hhmm(s.left) : "–", s.minutes == null ? "–" : `${num(s.minutes)} min`,
                  dist(s.from_previous_km) ?? (s.planned_leg ? `planned ${dist(s.planned_leg.km, s.planned_leg.kind)}` : "–"), dist(s.from_dealer_km) ?? "–",
                  s.visit_distance_m != null ? `${num(s.visit_distance_m)} m from the shop, ${s.visit_distance_m <= d.radius_m ? "inside" : "outside"}` : s.entered_at ? `inside from ${hhmm(s.entered_at)}` : "–"];
              })} /> : <p className="text-sm text-slate-600">No shop to show.</p>}
          </Card>
        </>
      )}
    </>
  );
}
