"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";
import { bdt, longDate, minutesToClock, num } from "@/lib/format";
import Link from "next/link";
import { MapLegend } from "@/components/kit/map-legend";
import { CoverageMap } from "@/components/CoverageMap";
import { SalesmanDay } from "@/components/SalesmanDay";
import type { DayList } from "@/lib/dayRoute";
import { markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { MapView, esc, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { Num } from "@/components/Tag";
import { Figure } from "@/components/kit/figure";
import { Card, DASH, ErrorBox, Loading, NeedsAnalysis, Notice, Page, ProductPicker, Select, Stat, Table, Toggle } from "@/components/ui";

const addDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }; // UTC both ways: no time-zone shift

type Net = "normal" | "monsoon";
type Route = { territory_id: string; week: number; day: number; planned: number; visited: number; dropped: number[]; km: number; day_min: number; bdt: number; baseline_km: number; baseline_day_min: number; baseline_bdt: number; km_saved: number; bdt_saved: number; boat_legs: number; unreachable_legs: number; status: string; areas?: string[]; upazilas?: string[] };
type Leg = { seq: number; shop_id: number | null; shop_name?: string | null; area?: string | null; lon: number; lat: number; arrive_min: number; leg_min: number | null; leg_km: number | null; boat_leg: boolean; product_units_month?: number; path?: [number, number][] | null };
type Resp = {
  tag: string; baseline: string; travel_times: string[]; cost_tags: { salesman: string; motorbike: string }; finished_at: string;
  totals: { network: string; planned: number; visited: number; km: number; baseline_km: number; bdt: number; baseline_bdt: number; boat_legs: number }[];
  territories: { territory_id: string; zone: string; name: string; shops: number }[];
  routes: Route[];
  day: { base: { lon: number; lat: number }; after: Leg[]; before: Leg[]; dropped: { shop_id: number; shop_name: string; area: string; lon: number; lat: number; tier: string; value_week: number }[] } | null;
};
const DAYS = [1, 2, 3, 4, 5, 6].map((d) => `Day ${d}`); // the beat has 6 working days; no weekday is assumed

type View = "day" | "plan";

/** Two views of the same salesmen: their day with the dealer, shops and visits, and the route the analysis suggests for the week. */
export default function RoutesPage() {
  const list = useApi<DayList>("/field/day-routes");
  const [picked, setPicked] = useState<View | null>(null);
  const view: View = picked ?? (list.data?.salesmen?.some((s) => s.days.length) ? "day" : "plan");
  const toggle = <Toggle label="View" value={view} onChange={setPicked} options={[{ value: "day", label: "Salesman's day" }, { value: "plan", label: "Route planner" }]} testId="route-view" />;
  if (view === "day") return <Page title="Salesman routes" back={DASH} icon="route" action={toggle} intro="Which dealer supplies each salesman, the shops assigned to them, and what was visited: the plan beside the recorded visits."><CoverageMap /><SalesmanDay list={list} /></Page>;
  return <Planner toggle={toggle} />;
}

function Planner({ toggle }: { toggle: React.ReactNode }) {
  const mark = markFor(useTheme());
  const [net, setNet] = useState<Net>("normal");
  const all = useApi<Resp>(`/engines/routes?network=${net}`);
  const hist = useApi<{ next_week: string | null }>("/company/sales-history").data;
  const [terr, setTerr] = useState<string>("");
  const [week, setWeek] = useState(1);
  const [day, setDay] = useState(1);
  const t = terr || all.data?.territories[0]?.territory_id || "";
  const weeks = useMemo(() => [...new Set((all.data?.routes ?? []).filter((r) => r.territory_id === t).map((r) => r.week))].sort(), [all.data, t]);
  const w = weeks.includes(week) ? week : (weeks[0] ?? 1);
  const [pid] = useProduct();
  const pname = useApi<{ id: number; name: string }[]>("/products").data?.find((p) => p.id === pid)?.name;
  const one = useApi<Resp>(t ? `/engines/routes?network=${net}&territory_id=${t}&week=${w}&day=${day}${pid ? `&product_id=${pid}` : ""}` : null);
  const [map, setMap] = useState<MLMap | null>(null);
  const d = one.data?.day;
  const weekRows = (all.data?.routes ?? []).filter((x) => x.territory_id === t && x.week === w).sort((a, b) => a.day - b.day);
  // week 1 of the plan is the week after the last week of sales; the plan is redone after each weekly update
  const weekStart = hist?.next_week ? addDays(hist.next_week, 7 * (w - 1)) : null;
  const tName = all.data?.territories.find((x) => x.territory_id === t)?.name;
  const r = one.data?.routes[0];

  useEffect(() => {
    if (!map || !d) return;
    // each leg follows its road; a leg without a stored line (older results) joins its two stops directly
    const roads = (legs: Leg[]) => legs.map((l, i) => l.path ?? [i ? [legs[i - 1].lon, legs[i - 1].lat] : [d.base.lon, d.base.lat], [l.lon, l.lat]]);
    const after = roads(d.after);
    const boats = after.filter((_, i) => d.after[i].boat_leg);
    const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
    const road = (legs: Leg[]) => fc(legs.length ? [{ type: "Feature", geometry: { type: "LineString", coordinates: roads(legs).flat() }, properties: {} }] : []); // a day without visits has no line
    setLayer(map, "before", road(d.before),
      [{ id: "before-l", type: "line", layout: { "line-join": "round" }, paint: { "line-color": mark.depot, "line-width": 2.5, "line-dasharray": [2, 1.5] } }]);
    setLayer(map, "after", road(d.after),
      [{ id: "after-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": mark.chain, "line-width": 4 } }]);
    setLayer(map, "boats", fc(boats.map((c) => ({ type: "Feature", geometry: { type: "LineString", coordinates: c }, properties: {} }))),
      [{ id: "boats-l", type: "line", paint: { "line-color": mark.shop, "line-width": 4, "line-dasharray": [1, 1] } }]);
    // arrows show the direction of travel; a label halfway shows the distance from stop to stop
    setLayer(map, "legs", fc(after.map((c) => ({ type: "Feature", geometry: { type: "LineString", coordinates: c }, properties: {} }))), [
      { id: "legs-a", type: "symbol", layout: { "symbol-placement": "line", "symbol-spacing": 70, "text-field": "▶", "text-size": 13, "text-font": ["Noto Sans Regular"], "text-keep-upright": false, "text-max-angle": 180, "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#0f766e", "text-halo-color": "#fff", "text-halo-width": 2 } },
    ]);
    const mid = (c: number[][]) => { const k = (c.length - 1) / 2, [a, b] = [c[Math.floor(k)], c[Math.ceil(k)]]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    setLayer(map, "km", fc(after.flatMap((c, i) => d.after[i].leg_km == null ? [] : [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: mid(c) }, properties: { km: `${num(d.after[i].leg_km, 1)} km` } }])),
      [{ id: "km-t", type: "symbol", layout: { "text-field": ["get", "km"], "text-size": 12, "text-font": ["Noto Sans Regular"] }, paint: { "text-color": "#111827", "text-halo-color": "#fff", "text-halo-width": 3 } }]);
    setLayer(map, "stops", fc(d.after.filter((l) => l.shop_id).map((l) => ({ type: "Feature", geometry: { type: "Point", coordinates: [l.lon, l.lat] }, properties: { seq: l.seq, shop: l.shop_name, area: l.area, name: `${l.shop_name}\n${l.area}`, at: minutesToClock(l.arrive_min), pu: l.product_units_month ?? -1, c: l.product_units_month == null ? mark.chain : l.product_units_month > 0 ? "#f59e0b" : "#cbd5e1" } }))),
      [{ id: "stops-c", type: "circle", paint: { "circle-radius": 9, "circle-color": ["get", "c"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } },
       nameLayer("stops-t"),
       { id: "stops-n", type: "symbol", layout: { "text-field": ["to-string", ["get", "seq"]], "text-size": 11, "text-font": ["Noto Sans Regular"], "text-padding": 0, "symbol-sort-key": ["get", "seq"] }, paint: { "text-color": ["match", ["get", "c"], mark.chain, "#ffffff", "#111827"] } }]);
    setLayer(map, "dropped", fc(d.dropped.map((x) => ({ type: "Feature", geometry: { type: "Point", coordinates: [x.lon, x.lat] }, properties: { shop: x.shop_name, area: x.area, name: `${x.shop_name}\n${x.area}`, tier: x.tier, v: Math.round(x.value_week) } }))),
      [{ id: "dropped-c", type: "circle", paint: { "circle-radius": 5, "circle-color": mark.missed, "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } }, nameLayer("dropped-t")]);
    setLayer(map, "base", fc([{ type: "Feature", geometry: { type: "Point", coordinates: [d.base.lon, d.base.lat] }, properties: {} }]),
      [{ id: "base-c", type: "circle", paint: { "circle-radius": 8, "circle-color": mark.factory, "circle-stroke-color": "#fde047", "circle-stroke-width": 3 } }]);
    fitTo(map, [...after.flat(), ...d.dropped.map((x) => [x.lon, x.lat])] as [number, number][]);
  }, [map, d, mark]);

  const onReady = useCallback((m: MLMap) => {
    setMap(m);
    m.on("click", (e: MapMouseEvent) => {
      const f = m.queryRenderedFeatures(e.point, { layers: ["stops-c", "dropped-c", "base-c"].filter((l) => m.getLayer(l)) })[0];
      if (!f) return;
      const p = f.properties as Record<string, unknown>;
      const html = f.layer.id === "stops-c" ? `<b>Stop ${p.seq} · ${esc(p.shop)}</b><br/>${esc(p.area)}<br/>Arrives ${p.at}${Number(p.pu) >= 0 ? `<br/>Target for the chosen product: ${num(Number(p.pu), 1)} units/month` : ""}` : f.layer.id === "dropped-c" ? `<b>Dropped today · ${esc(p.shop)}</b> (tier ${p.tier})<br/>${esc(p.area)}<br/>Lowest value per minute: ${bdt(Number(p.v))}/week` : "<b>Salesman base</b>";
      import("maplibre-gl").then(({ Popup }) => new Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML(html).addTo(m));
    });
  }, []);

  const tags = one.data?.cost_tags;
  const pStops = pid && d ? d.after.filter((l) => l.shop_id && (l.product_units_month ?? 0) > 0) : null;
  const tot = all.data?.totals.find((x) => x.network === net);
  const osrm = !!one.data?.travel_times.includes("osrm");
  const roadSrc = osrm ? "OSRM car routing on OpenStreetMap roads" : "our OpenStreetMap road graph with a set speed per road class";
  const src = `OR-Tools order of visits; distances from ${roadSrc}; costs from salary and motorbike cost items`;
  if (all.notFound) return <Page title="Route planner" back={DASH} icon="route" action={toggle}><NeedsAnalysis what="routes" /></Page>;

  return (
    <Page
      title="Route planner"
      back={DASH}
      icon="route"
      action={toggle}
      intro="Each salesman's plan for the coming week: which areas he visits on which day, and the best order of shops. The plan covers 7 days; after the week, add its sales on the weekly update page and the plan is made again. Switch to Monsoon to see flooded roads removed and boat trips added."
      ready={!!one.data || !!one.error}
      summary={tot && (
        <>
          <p>Across all salesmen, the planned routes drive <b>{num(tot.km)} km</b> instead of {num(tot.baseline_km)} km {net === "monsoon" ? "in a monsoon week" : "over a 2-week beat"}. {tot.baseline_km - tot.km >= 0
            ? <>That saves <b>{num(tot.baseline_km - tot.km)} km and {bdt(tot.baseline_bdt - tot.bdt)}</b>.</>
            : <>That is <b>{num(tot.km - tot.baseline_km)} km and {bdt(tot.bdt - tot.baseline_bdt)} more</b> than simply going to the nearest next shop, so there is no saving with this data.</>}</p>
          <p>{num(tot.visited)} of {num(tot.planned)} planned visits fit into the working day{tot.planned > tot.visited ? "; the rest are the lowest-value shops, moved to another day" : ""}.</p>
          {r && <p>Selected: <b>{t}</b>, {weekStart ? `week of ${longDate(weekStart)}` : `week ${w}`}, day {day}: {(r.areas ?? []).join(", ") || "no visits"}. {num(r.km, 1)} km, about {num(r.day_min / 60, 1)} hours, {r.visited} shops.</p>}
        </>
      )}
    >
      <Card>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select label="Salesman (territory)" value={t} onChange={setTerr} options={(all.data?.territories ?? []).map((x) => ({ value: x.territory_id, label: `${x.territory_id} · ${x.name}` }))} testId="territory" />
          <Select label="Week" value={w} onChange={setWeek} options={weeks.map((x) => ({ value: x, label: hist?.next_week ? `Week of ${longDate(addDays(hist.next_week, 7 * (x - 1)))}` : `Week ${x}` }))} />
          <Select label="Day" value={day} onChange={setDay} options={DAYS.map((x, i) => ({ value: i + 1, label: x }))} testId="day" />
          <ProductPicker />
          <div><div className="mb-1 text-sm font-medium text-slate-700">Season</div><Toggle label="Season" value={net} onChange={setNet} options={[{ value: "normal", label: "Normal roads" }, { value: "monsoon", label: "Monsoon" }]} testId="network" /></div>
        </div>
      </Card>
      {weekRows.length > 0 && (
        <Card title={`${t}${tName ? ` · ${tName}` : ""}: plan for the ${weekStart ? `week of ${longDate(weekStart)}` : `week ${w}`}`} aside={<Link href="/company/weekly" className="text-teal-800 underline">Next update: add this week&apos;s sales</Link>}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums" data-testid="week-plan">
              <thead><tr className="border-b border-slate-200 text-left text-[13px] text-slate-600"><th className="px-2 py-2 font-medium">Day</th><th className="px-2 py-2 font-medium">Areas visited (union / ward, in visit order)</th><th className="px-2 py-2 font-medium">Upazila</th><th className="px-2 py-2 text-right font-medium">Shops</th><th className="px-2 py-2 text-right font-medium">Km</th><th className="px-2 py-2 text-right font-medium">Hours</th><th className="px-2 py-2 text-right font-medium">Cost</th></tr></thead>
              <tbody>
                {weekRows.map((x) => (
                  <tr key={x.day} onClick={() => setDay(x.day)} className={`cursor-pointer border-b border-slate-100 align-top hover:bg-teal-50 ${x.day === day ? "bg-teal-50 font-medium" : ""}`} data-testid={`plan-day-${x.day}`}>
                    <td className="whitespace-nowrap px-2 py-2"><button type="button" aria-pressed={x.day === day} onClick={(e) => { e.stopPropagation(); setDay(x.day); }} className="font-medium text-brand-700 hover:underline">Day {x.day}</button></td>
                    <td className="px-2 py-2">{(x.areas ?? []).join(" → ") || <span className="text-slate-400">no visits</span>}</td>
                    <td className="px-2 py-2 text-slate-600">{(x.upazilas ?? []).join(", ")}</td>
                    <td className="px-2 py-2 text-right">{x.visited}{x.planned > x.visited ? ` of ${x.planned}` : ""}</td>
                    <td className="px-2 py-2 text-right"><Num tag={tags?.motorbike ?? all.data?.cost_tags.motorbike} source={src}>{num(x.km, 1)}</Num></td>
                    <td className="px-2 py-2 text-right">{num(x.day_min / 60, 1)}</td>
                    <td className="px-2 py-2 text-right"><Num tag={tags?.salesman ?? all.data?.cost_tags.salesman} source={src}>{bdt(x.bdt)}</Num></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">Click a day to see its route on the map below. Shops visited every week (tier A) appear in both weeks; tier B shops every second week.</p>
        </Card>
      )}
      {(all.error || one.error) && <ErrorBox error={(all.error || one.error)!} onRetry={() => { all.reload(); one.reload(); }} />}
      {!one.data && !one.error && <Loading what="Loading route" />}
      {r && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="route-cards">
          <Stat label="Kilometres" value={<Num tag={tags?.motorbike} source={src}>{num(r.km, 1)} km</Num>} sub={<>before {num(r.baseline_km, 1)} km · saved <b>{num(r.km_saved, 1)} km</b></>} />
          <Stat label="Working time" value={<Num tag="estimated" source={`Travel times from ${roadSrc}, plus 12 min per visit. Speeds are estimates, not measured in Sylhet`}>{num(r.day_min / 60, 1)} h</Num>} sub={`before ${num(r.baseline_day_min / 60, 1)} h of an 8-hour shift`} />
          <Stat label="Cost of the day" value={<Num tag={tags?.salesman} source={src}><Figure value={r.bdt} unit="bdt" /></Num>} sub={<>before {bdt(r.baseline_bdt)} · saved <b>{bdt(r.bdt_saved)}</b></>} />
          <Stat label="Visits" value={`${r.visited} of ${r.planned}`} sub={`${r.dropped.length} dropped (lowest value first)${r.boat_legs ? ` · ${r.boat_legs} boat legs` : ""}`} />
        </div>
      )}
      {pStops && pname && (
        <Notice>
          A route visits shops, not products. On this day <b>{pStops.length} of {d!.after.filter((l) => l.shop_id).length} stops</b> should take <b>{pname}</b> ({num(pStops.reduce((a, l) => a + (l.product_units_month ?? 0), 0), 1)} units a month in total){pStops.length ? <>: stops {pStops.map((l) => l.seq).join(", ")}. They are orange on the map.</> : "."}
        </Notice>
      )}
      <Card title="Before and after" aside={one.data?.baseline}>
        <MapView onReady={onReady} className="h-[460px]" label="Map of the salesman's route, before and after" />
        <MapLegend title="Map key" items={[{ color: mark.chain, label: "After: optimised order", shape: "line" }, { color: mark.depot, label: "Before: nearest-next order (estimated baseline)", dashed: true }, { color: mark.shop, label: "Boat leg", dashed: true }, { color: mark.missed, label: "Visit dropped today", problem: true }, ...(pid ? [{ color: "#f59e0b", label: "Stop that sells the chosen product" }] : []), { color: mark.factory, label: "Base, where the day starts and ends", shape: "ring" as const }]} />
        <p className="mt-1 text-xs text-slate-500">{d && !d.after.length ? "No visits fit on this day, so the salesman does not travel." : d?.after.some((l) => l.path) ? net === "monsoon" ? "Lines follow the dry roads. Straight parts cross water or flooded ground: a boat between two ghats, or the way from a shop to its nearest dry road." : "Lines follow the roads between stops; short straight ends join a shop to its nearest road. Where both orders use the same road, only the green line shows." : "Straight lines join the stops; run the analysis again to see the roads."} Distances and estimated times: {roadSrc} ({net === "monsoon" ? "flooded roads removed, boats added" : "normal season"}).</p>
        {!!d?.after.length && (
          <div className="mt-4">
            <h3 className="mb-1 text-sm font-semibold text-slate-800">Shop to shop</h3>
            <p className="mb-1 text-xs text-slate-500">The numbers match the map; zoom in where shops are close together. The order is the one with the least total driving time found for the day, so a single step is not always the nearest shop.</p>
            <Table testId="stops" head={["Stop", "Shop", "Area", "From the stop before", "Arrives"]}
              rows={d.after.map((l) => [l.shop_id ? l.seq : "–", l.shop_id ? <b key="n">{l.shop_name}</b> : "Back to base", l.area ?? "–",
                <span key="k" className="whitespace-nowrap">{l.leg_km == null ? "–" : `${num(l.leg_km, 1)} km`}{l.leg_min == null ? "" : ` · ${num(l.leg_min)} min`}{l.boat_leg ? " · boat" : ""}</span>, minutesToClock(l.arrive_min)])} />
          </div>
        )}
      </Card>
      {tot && (
        <Card title={`All salesmen, ${net === "monsoon" ? "a monsoon week" : "a 2-week beat cycle"}`}>
          <div className="grid gap-3 text-sm sm:grid-cols-4">
            <div><div className="text-xs text-slate-500">Visits fitted</div>{num(tot.visited)} of {num(tot.planned)}</div>
            <div><div className="text-xs text-slate-500">Kilometres</div><Num tag={tags?.motorbike} source={src}>{num(tot.km)} km</Num> (before {num(tot.baseline_km)})</div>
            <div><div className="text-xs text-slate-500">Cost</div><Num tag={tags?.salesman} source={src}>{bdt(tot.bdt)}</Num> (before {bdt(tot.baseline_bdt)})</div>
            <div><div className="text-xs text-slate-500">{tot.baseline_bdt >= tot.bdt ? "Saved" : "Extra cost"}</div><b>{bdt(Math.abs(tot.baseline_bdt - tot.bdt))}</b>{tot.boat_legs ? ` · ${tot.boat_legs} boat legs` : ""}</div>
          </div>
          {net === "monsoon" && <Notice kind="warn">In the monsoon many haor roads are cut. Visits that cannot be reached in the shift are dropped, lowest value first.</Notice>}
        </Card>
      )}
    </Page>
  );
}
