"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { paletteFor } from "@/lib/palette";
import { useTheme } from "@/lib/theme";
import { useChartTheme } from "@/lib/chartTheme";
import { axisMin, costTrendSentence } from "@/lib/sentences";
import { ChartFrame, axis, endLabel, grid, tooltip } from "@/components/kit/chart-frame";
import { MapLegend } from "@/components/kit/map-legend";
import { Figure } from "@/components/kit/figure";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";
import { OPTION_LABEL, bdt, num, pct, plural } from "@/lib/format";
import { MapView, arrowLayer, fitTo, nameLayer, popupCards, setFactories, setLayer } from "@/components/MapView";
import { SupplyChainMap } from "@/components/SupplyChainMap";
import { markFor, card } from "@/lib/supply";
import { Num, TagBadge } from "@/components/Tag";
import { Button, Card, DASH, ErrorBox, Loading, NeedsAnalysis, Notice, Page, ProductPicker, Stat, Table } from "@/components/ui";

type PlaceRow = { place_id: string; name: string; district: string; lon: number; lat: number; units_day: number; shops: number; haor_share: number; potential: number | null; hotspot: string | null; factory_km: number; mode: string; site_id: string | null; site_name: string | null; lastmile_km: number | null; monthly_bdt: number; bdt_per_unit: number; direct_bdt: number | null; distributor_bdt: number | null; tag: string; quote_needed: boolean; path?: [number, number][] | null };
type Site = { site_id: string; name: string; district: string; lon: number; lat: number; kind: string; sqft: number; staff: number; places: number; place_names: string; units_day: number; factory_km: number; monthly_bdt: number; capex_bdt: number; tag: string; npv_own_minus_rent_bdt: number; irr_pct: number | null; break_even_rent: number; own_or_rent: string; dcf_sqft: number; dcf_capex_bdt: number; dcf_tag: string };
type Line = { place_id: string; component: string; monthly_bdt: number; tag: string; keys: string[] };
type Plan = { status: string; gap: number | null; method: string; seconds: number };
type Totals = { monthly_bdt: number; capex_bdt: number; sites: number; places: number; units_day: number };
type Unserved = { place_id: string; name: string; district: string; lon: number; lat: number; potential: number; hotspot: string | null; factory_km: number; nearest_site?: string; nearest_site_km?: number };
type Dist = {
  tag: string; plan: Plan; totals: Totals; banner: string | null; factory: { city: string; lon: number; lat: number }; distance_source: string;
  savings: { compared_with: string; compared_with_is_current: boolean; baseline_monthly_bdt: number | null; monthly_saving_bdt: number | null; saving_pct: number | null };
  places: PlaceRow[]; sites: Site[]; lines: Line[]; sensitivity: { units_day: number; bdt_per_unit: number; sites: number }[]; unserved: Unserved[]; simplifications: string;
  product: ProductPart | null;
};
type ProductPart = { product_id: number; units_day: number; monthly_bdt: number; share_of_units: number; bdt_per_unit: number | null; places_selling: number; method: string; places: { place_id: string; units_day: number; share: number; monthly_bdt: number; bdt_per_unit: number | null }[] };
type WhatIf = { plan: Plan; totals: Totals; places: PlaceRow[]; sites: Site[] };
type Cost = { key: string; value: number | null; value_min: number | null; value_max: number | null; unit: string; source: string; as_of: string; tag: string };
type Vendors = { vendors: { name: string; kind: string | string[]; quote_status: string; last_quote: unknown }[] };

const MODES = ["direct", "local_distributor", "rented_warehouse", "own_warehouse", "shared_warehouse", "full_3pl"];
const label = (m: string) => OPTION_LABEL[m] ?? m;
const src = "Distribution engine (HiGHS MILP) with costs from the cost table";

function Route({ p, factory, siteKm }: { p: PlaceRow; factory: string; siteKm?: number }) {
  const hop = "mx-1 text-slate-400";
  return p.site_name ? (
    <span>Factory ({factory}) <span className={hop}>→ truck {num(siteKm)} km →</span> <b>{p.site_name}</b> warehouse <span className={hop}>→ {p.mode === "full_3pl" ? "3PL delivery" : "van"} {num(p.lastmile_km, 0)} km →</span> {p.name}</span>
  ) : p.mode === "direct" ? (
    <span>Factory ({factory}) <span className={hop}>→ courier, about {num(p.factory_km)} km →</span> {p.name}</span>
  ) : (
    <span>Factory ({factory}) <span className={hop}>→ truck {num(p.factory_km)} km →</span> distributor in {p.name}</span>
  );
}

export default function DistributionPage() {
  const theme = useTheme(), mark = markFor(theme);
  const modeColor = useMemo<Record<string, string>>(() => Object.fromEntries(MODES.map((m, i) => [m, paletteFor(theme)[i]])), [theme]);
  const ct = useChartTheme();
  const [pid] = useProduct();
  const pname = useApi<{ id: number; name: string }[]>("/products").data?.find((p) => p.id === pid)?.name;
  const { data, error, notFound, reload } = useApi<Dist>(`/engines/distribution${pid ? `?product_id=${pid}` : ""}`);
  const costs = useApi<{ items: Cost[] }>("/costs").data;
  const vendors = useApi<Vendors>("/vendors").data;
  const [open, setOpen] = useState<string | null>(null);
  const baseVolume = Math.round(data?.totals.units_day ?? 0);
  const [vol, setVol] = useState<number | null>(null);
  const [fuel, setFuel] = useState(1);
  const [rate, setRate] = useState<number | null>(null);
  const [whatIf, setWhatIf] = useState<WhatIf | null>(null);
  const [wiErr, setWiErr] = useState<string | null>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const changed = (vol !== null && vol !== baseVolume) || fuel !== 1 || rate !== null;

  useEffect(() => {
    if (!data || !changed) { setWhatIf(null); return; }
    const t = setTimeout(() => {
      api<WhatIf>("/engines/distribution/what-if", { method: "POST", json: { units_per_day: Math.max(300, vol ?? baseVolume), fuel_price_factor: fuel, interest_rate_pct: rate } })
        .then((r) => { setWhatIf(r); setWiErr(null); })
        .catch((e) => setWiErr(e.message));
    }, 400);
    return () => clearTimeout(t);
  }, [vol, fuel, rate, data, changed, baseVolume]);

  const view = whatIf ?? data;
  const places = view?.places;
  const sites = view?.sites;
  useEffect(() => {
    if (!map || !places || !sites || !data) return;
    const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
    const pt = (lon: number, lat: number, props: Record<string, unknown>): GeoJSON.Feature => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: props });
    const siteAt = Object.fromEntries(sites.map((s) => [s.site_id, s]));
    // one colour from the factory to the place; the marker colours still show how each place is served
    setLayer(map, "links", fc([...sites.map((s) => ({ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: [[data.factory.lon, data.factory.lat], [s.lon, s.lat]] }, properties: {} })), ...places.filter((p) => p.site_id && siteAt[p.site_id]).map((p) => ({ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: p.path ?? [[siteAt[p.site_id!].lon, siteAt[p.site_id!].lat], [p.lon, p.lat]] }, properties: {} }))]),
      [{ id: "links-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": mark.chain, "line-width": 2.5 } }, arrowLayer("links-a", mark.chain)]);
    setFactories(map, "plan-factory", fc([pt(data.factory.lon, data.factory.lat, { kind: "factory", name: `Factory, ${data.factory.city}` })]));
    setLayer(map, "unserved", fc(data.unserved.map((u) => pt(u.lon, u.lat, { name: u.name, pot: u.potential, near: u.nearest_site ?? "", km: u.nearest_site_km ?? "" }))),
      [{ id: "unserved-c", type: "circle", paint: { "circle-radius": 5, "circle-color": "#ffffff", "circle-stroke-color": mark.other, "circle-stroke-width": 2 } }, nameLayer("unserved-t")]);
    setLayer(map, "places", fc(places.map((p) => pt(p.lon, p.lat, { id: p.place_id, name: p.name, mode: label(p.mode), via: p.site_name ?? "", c: modeColor[p.mode] ?? mark.other, r: 4 + Math.sqrt(p.units_day), cost: p.monthly_bdt, unit: p.bdt_per_unit }))),
      [{ id: "places-c", type: "circle", paint: { "circle-radius": ["min", 14, ["get", "r"]], "circle-color": ["get", "c"], "circle-opacity": 0.85, "circle-stroke-color": "#fff", "circle-stroke-width": 1 } },
       { ...nameLayer("places-t", ["/", ["+", 4, ["min", 14, ["get", "r"]]], 11]), filter: ["!", ["in", ["get", "id"], ["literal", sites.map((s) => s.site_id)]]] }]); // a warehouse writes its own name
    setLayer(map, "sites", fc(sites.map((s) => pt(s.lon, s.lat, { name: s.name, kind: label(s.kind), c: modeColor[s.kind], n: s.places }))),
      [{ id: "sites-c", type: "circle", paint: { "circle-radius": 11, "circle-color": mark.factory, "circle-stroke-color": ["get", "c"], "circle-stroke-width": 4 } },
       { id: "sites-t", type: "symbol", layout: { "text-field": ["get", "name"], "text-offset": [0, 1.6], "text-size": 12, "text-font": ["Noto Sans Regular"] }, paint: { "text-color": "#111827", "text-halo-color": "#fff", "text-halo-width": 1.5 } }]);
    fitTo(map, [...places.map((p) => [p.lon, p.lat]), ...data.unserved.map((u) => [u.lon, u.lat])] as [number, number][]);
  }, [map, places, sites, data, mark, modeColor]);

  const onReady = useCallback((m: MLMap) => {
    setMap(m);
    popupCards(m, () => ({
      "sites-c": (p) => card({ title: String(p.name), kind: `Planned warehouse, ${String(p.kind).toLowerCase()}`, color: mark.factory, rows: [["Serves", `${p.n} places`]], note: "Suggested by this analysis. It does not exist yet." }),
      "places-c": (p) => card({ title: String(p.name), kind: "Place you sell to", color: String(p.c), rows: [["Best way", String(p.mode)], ["From", String(p.via)], ["Cost a month", bdt(Number(p.cost))], ["Cost per unit", `৳${num(Number(p.unit), 2)}`]] }),
      "unserved-c": (p) => card({ title: String(p.name), kind: "Hotspot place, no sales yet", color: mark.depot, rows: [["Potential", `${p.pot} of 100`], ["Nearest warehouse", p.near ? `${p.near}, about ${p.km} km by road (estimate)` : null]] }),
      "plan-factory-c": (p) => card({ title: String(p.name), kind: "Factory", color: mark.factory, rows: [], note: "Centre of the city: the exact address is not stored." }),
    }));
  }, [mark]);

  const byMode = useMemo(() => {
    const o: Record<string, number> = {};
    for (const p of places ?? []) o[p.mode] = (o[p.mode] ?? 0) + 1;
    return o;
  }, [places]);

  const head = { title: "Distribution", back: DASH, icon: "truck" as const };
  if (notFound) return <Page {...head}><NeedsAnalysis what="distribution results" /></Page>;
  if (error) return <Page {...head}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data || !view) return <Page {...head} ready={false}><Loading what="Loading distribution" /></Page>;

  const tot = view.totals;
  const quoteNeeded = (costs?.items ?? []).filter((c) => c.tag === "quote_needed");
  const usedKeys = new Set(data.lines.flatMap((l) => l.keys));
  const sv = data.savings;
  const f = data.factory.city;

  return (
    <Page
      {...head}
      intro={`For every upazila where you sell, this page prices each way to get goods there from your factory in ${f}: courier direct, a local distributor, or a truck to one of a few warehouses and a van (or 3PL) from there. The optimiser chooses where to put warehouses, whether to rent or build each one, and the cheapest way for every place.`}
      ready
      summary={
        <>
          <p>From the factory in <b>{f}</b> to <b>{num(data.totals.places)} places</b>: the cheapest plan costs <b>{bdt(data.totals.monthly_bdt)} a month</b>{sv.monthly_saving_bdt != null && sv.monthly_saving_bdt > 0 ? <>, <b>{bdt(sv.monthly_saving_bdt)} less</b> ({pct(sv.saving_pct)}) than {sv.compared_with_is_current ? "your current way" : "sending everything by courier"}</> : null}.</p>
          <p>{data.sites.length ? <>Open <b>{data.sites.length} warehouse{data.sites.length > 1 ? "s" : ""}</b>: {data.sites.map((s) => `${s.name} (${label(s.kind).toLowerCase()}, serves ${s.places} places)`).join("; ")}.</> : <>No warehouse pays off at today&apos;s volume.</>} {Object.entries(byMode).filter(([m]) => m === "direct" || m === "local_distributor").map(([m, n]) => `${n} place${n > 1 ? "s" : ""} by ${label(m).toLowerCase()}`).join(", ")}{byMode.direct || byMode.local_distributor ? "." : ""}</p>
          {data.sites.map((s) => <p key={s.site_id}>Rent or build at {s.name}? <b>{s.own_or_rent === "own" ? "Building pays off" : "Rent"}</b> (break-even rent ৳{num(s.break_even_rent, 2)} per sq ft a month).</p>)}
        </>
      }
    >
      <Card><div className="flex flex-wrap items-end gap-3"><div className="w-64"><ProductPicker /></div><p className="pb-2 text-xs text-slate-500">The warehouses and vans are shared by all products. Choose a product to see its volume and its part of the cost in each place.</p></div></Card>
      {data.product && pname && (() => {
        const pp = data.product;
        const name = Object.fromEntries(data.places.map((p) => [p.place_id, p]));
        return (
          <Card title={`${pname} in this network`} aside={<TagBadge tag={data.tag} source={pp.method} />}>
            <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="product-part">
              <Stat label="Units a day" value={num(pp.units_day, 1)} sub={`${pct(pp.share_of_units * 100)} of all units`} />
              <Stat label="Its part of the monthly cost" value={<Figure value={pp.monthly_bdt} unit="bdt" />} sub={`of ${bdt(data.totals.monthly_bdt)} for all products`} />
              <Stat label="Cost per unit" value={pp.bdt_per_unit == null ? "–" : `৳${num(pp.bdt_per_unit, 2)}`} sub="to get one unit to the shop" />
              <Stat label="Places selling it" value={`${pp.places_selling} of ${data.places.length}`} />
            </div>
            <Table
              head={["Place", "Best way", "Units/day", "Share of place volume", "Its cost / month", "Per unit"]}
              rows={pp.places.filter((x) => x.units_day > 0).sort((a, b) => b.units_day - a.units_day).map((x) => [
                <b key="n">{name[x.place_id]?.name ?? x.place_id}</b>, label(name[x.place_id]?.mode ?? ""), num(x.units_day, 1), pct(x.share * 100), bdt(x.monthly_bdt), x.bdt_per_unit == null ? "–" : `৳${num(x.bdt_per_unit, 2)}`,
              ])}
            />
            <p className="mt-2 text-xs text-slate-500">{pp.method}</p>
          </Card>
        );
      })()}
      {data.banner && <Notice kind="warn"><b>Confirm with real quotes.</b> {data.banner.replace(/^Confirm with real quotes:\s*/, "")}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={whatIf ? "What-if monthly cost" : "Cheapest plan, per month"} value={<Num tag={data.tag} source={src}><Figure value={tot.monthly_bdt} unit="bdt" /></Num>} sub={`${view.plan.status === "optimal" ? "Best possible plan found" : view.plan.status}`} />
        <Stat label={`Saving vs ${sv.compared_with_is_current ? "your current way" : "courier for all"}`} value={<Num tag={data.tag} source={src}><Figure value={sv.monthly_saving_bdt} unit="bdt" /></Num>} sub={`${pct(sv.saving_pct)} less than ${bdt(sv.baseline_monthly_bdt)}`} />
        <Stat label="Warehouses to open" value={<Num tag={data.tag} source={src}><Figure value={tot.sites} unit="count" /></Num>} sub={(sites ?? []).map((s) => s.name).join(", ") || "none"} />
        <Stat label="Capex needed" value={<Num tag={data.tag} source={src}><Figure value={tot.capex_bdt} unit="bdt" /></Num>} sub={`${num(vol ?? baseVolume)} units/day (forecast P50)`} />
      </div>
      <SupplyChainMap />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="The suggested warehouse plan" aside={whatIf ? "What-if result" : `Factory in ${f}, about ${num(Math.min(...data.places.map((p) => p.factory_km)))}–${num(Math.max(...data.places.map((p) => p.factory_km)))} km away`}>
          <MapView onReady={onReady} className="h-[460px]" label="Map of warehouses and the places they serve" />
          <MapLegend title="Map key: colour is how a place is served" items={[{ color: mark.factory, label: "Warehouse, ring colour shows its kind", shape: "ring" }, ...Object.keys(byMode).map((m) => ({ color: modeColor[m], label: label(m) })), { color: mark.other, label: "Hotspot place with no sales yet", shape: "ring" }, { color: mark.chain, label: "Way of the goods: factory, warehouse, place", shape: "line" }, { color: mark.factory, label: "Factory", shape: "factory" }]} />
          <p className="mt-1 text-xs text-slate-500">Dot size = units a day. {places?.some((p) => p.path) ? "Lines follow the road from the warehouse to each place it serves; the line from the factory to a warehouse is straight." : "Lines join each place to the warehouse that serves it; run the analysis again to see the roads."} Point at or tap a dot for its cost.</p>
        </Card>
        <Card title="What if?" aside="Recalculated now, not saved">
          <div className="space-y-4 text-sm">
            <label className="block">
              <span className="flex justify-between"><span>Volume</span><b>{num(vol ?? baseVolume)} units/day</b></span>
              <input type="range" min={300} max={35000} step={100} value={Math.max(300, vol ?? baseVolume)} onChange={(e) => setVol(Number(e.target.value))} className="w-full accent-teal-700" aria-label="Volume units per day" data-testid="volume" />
            </label>
            <label className="block">
              <span className="flex justify-between"><span>Fuel price</span><b>{fuel === 1 ? "today" : `${fuel > 1 ? "+" : ""}${Math.round((fuel - 1) * 100)}%`}</b></span>
              <input type="range" min={0.5} max={2} step={0.05} value={fuel} onChange={(e) => setFuel(Number(e.target.value))} className="w-full accent-teal-700" aria-label="Fuel price factor" />
            </label>
            <label className="block">
              <span className="flex justify-between"><span>Interest rate</span><b>{rate == null ? "today" : pct(rate)}</b></span>
              <input type="range" min={0} max={30} step={0.5} value={rate ?? 13.5} onChange={(e) => setRate(Number(e.target.value))} className="w-full accent-teal-700" aria-label="Interest rate" />
            </label>
            <Button kind="secondary" onClick={() => { setVol(null); setFuel(1); setRate(null); }}>Reset</Button>
            {wiErr && <ErrorBox error={wiErr} />}
            {whatIf && <div className="rounded-lg bg-slate-50 p-2 text-xs">Warehouses: {whatIf.sites.map((s) => `${s.name} (${label(s.kind)})`).join(", ") || "none"}. The map and tables show this what-if.</div>}
          </div>
        </Card>
      </div>
      <Card title="Warehouses: where, what kind, rent or build" aside="Only these places get a warehouse; every other place is served from one of them, by courier or by a distributor">
        {sites && sites.length ? (
          <Table
            testId="sites"
            head={["Warehouse at", "Kind", "Size", "Serves", "Units/day", "Per month", "Capex", "Rent or build here?"]}
            rows={sites.map((s) => [
              <span key="n"><b>{s.name}</b><div className="text-xs text-slate-500">{s.district} · {num(s.factory_km)} km from factory</div></span>,
              label(s.kind),
              `${num(s.sqft)} sq ft${s.staff ? ` · ${s.staff} staff` : ""}`,
              <span key="p" className="text-xs">{s.places} places: {s.place_names}</span>,
              num(s.units_day, 1),
              <Num key="m" tag={s.tag} source="Space and staff of this site">{bdt(s.monthly_bdt)}</Num>,
              <Num key="c" tag={s.tag} source="Land and building">{bdt(s.capex_bdt)}</Num>,
              <span key="d"><b>{s.own_or_rent === "own" ? "Build" : "Rent"}</b><div className="text-xs text-slate-500">Own minus rent over 15 years: <Num tag={s.dcf_tag} source={`DCF for a ${num(s.dcf_sqft)} sq ft warehouse, capex ${bdt(s.dcf_capex_bdt)}`}>{bdt(s.npv_own_minus_rent_bdt)}</Num>. Building pays if rent is above ৳{num(s.break_even_rent, 2)}/sq ft.</div></span>,
            ])}
          />
        ) : <p className="text-sm text-slate-600">No warehouse is cheaper than courier and distributors at this volume. Move the volume slider to see when one pays off.</p>}
      </Card>
      <Card title="Every place: route from the factory and its monthly cost" aside="Tap a row to see its cost lines">
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums" data-testid="places">
            <thead><tr className="border-b border-slate-200 text-left text-[13px] text-slate-600"><th className="px-2 py-2 font-medium">Place</th><th className="px-2 py-2 font-medium">Best way</th><th className="px-2 py-2 font-medium">Route</th><th className="px-2 py-2 text-right font-medium">Units/day</th><th className="px-2 py-2 text-right font-medium">Per month</th><th className="px-2 py-2 text-right font-medium">Per unit</th><th className="px-2 py-2 text-right font-medium">Courier would cost</th><th className="px-2 py-2 text-right font-medium">Distributor would cost</th><th className="px-2 py-2 text-right font-medium">Hotspot potential</th></tr></thead>
            <tbody>
              {[...(places ?? [])].sort((a, b) => b.units_day - a.units_day).map((p) => (
                <Fragment key={p.place_id}>
                  <tr className={`cursor-pointer border-b border-slate-100 align-top hover:bg-teal-50 ${open === p.place_id ? "bg-teal-50" : ""}`} onClick={() => setOpen(open === p.place_id ? null : p.place_id)}>
                    <td className="px-2 py-2"><button type="button" aria-expanded={open === p.place_id} onClick={(e) => { e.stopPropagation(); setOpen(open === p.place_id ? null : p.place_id); }} className="text-left font-semibold text-slate-900 hover:underline">{p.name}</button><div className="text-xs text-slate-500">{p.district} · {p.shops} shops{p.haor_share > 0 ? ` · ${pct(p.haor_share * 100, 0)} haor` : ""}</div></td>
                    <td className="px-2 py-2"><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: modeColor[p.mode] }} />{label(p.mode)}</span></td>
                    <td className="px-2 py-2 text-xs"><Route p={p} factory={f} siteKm={sites?.find((s) => s.site_id === p.site_id)?.factory_km} /></td>
                    <td className="px-2 py-2 text-right">{num(p.units_day, 1)}</td>
                    <td className="px-2 py-2 text-right"><Num tag={p.tag} source={src}>{bdt(p.monthly_bdt)}</Num></td>
                    <td className="px-2 py-2 text-right">৳{num(p.bdt_per_unit, 2)}</td>
                    <td className="px-2 py-2 text-right text-slate-600">{bdt(p.direct_bdt)}</td>
                    <td className="px-2 py-2 text-right text-slate-600">{bdt(p.distributor_bdt)}</td>
                    <td className="px-2 py-2 text-right">{p.potential == null ? "–" : <Num tag="estimated" source={p.hotspot ? `Hotspots engine; best spot: ${p.hotspot}` : "Hotspots engine"}>{num(p.potential)}</Num>}</td>
                  </tr>
                  {open === p.place_id && !whatIf && (
                    <tr><td colSpan={9} className="bg-slate-50 px-3 py-2">
                      {p.hotspot && <p className="mb-2 text-xs text-slate-600">Best hotspot here: {p.hotspot}</p>}
                      <Table head={["Cost line", "Per month", "Cost items"]} rows={data.lines.filter((l) => l.place_id === p.place_id).map((l) => [l.component, <Num key="v" tag={l.tag} source={l.keys.join(", ")}>{bdt(l.monthly_bdt)}</Num>, <span key="k" className="font-mono text-xs text-slate-600">{l.keys.join(", ")}</span>])} />
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {data.unserved.length > 0 && (
        <Card title="Hotspot places with no sales yet" aside="High potential, so worth opening; the cost to serve depends on the volume you reach">
          <Table
            testId="unserved"
            head={["Place", "Hotspot potential", "Best spot", "From factory", "Nearest planned warehouse"]}
            rows={data.unserved.slice(0, 10).map((u) => [<span key="n"><b>{u.name}</b><div className="text-xs text-slate-500">{u.district}</div></span>, <Num key="p" tag="estimated" source="Hotspots engine">{num(u.potential)}</Num>, <span key="h" className="text-xs">{u.hotspot ?? "–"}</span>, `${num(u.factory_km)} km`, u.nearest_site ? `${u.nearest_site}, about ${num(u.nearest_site_km)} km` : "–"])}
          />
        </Card>
      )}
      <ChartFrame
        title="Cost per unit as volume grows"
        tag={data.tag}
        source={src}
        answer={costTrendSentence(data.sensitivity)}
        alt={`Line chart of the cost per unit against units a day. ${costTrendSentence(data.sensitivity) ?? ""}`}
        legend={[{ color: ct.main, label: "Cost per unit (৳)" }]}
        empty={data.sensitivity.length ? undefined : "No volumes were tested. Run the analysis again."}
        note="The plan is re-solved at each volume from 300 to 35,000 units a day. Hover or tap a point to see how many warehouses it opens."
        table={{ head: ["Units a day", "Cost per unit", "Warehouses"], align: ["right", "right", "right"], rows: data.sensitivity.map((r) => [num(r.units_day), `৳${num(r.bdt_per_unit, 2)}`, num(r.sites)]) }}
        height="h-56"
      >
        <ResponsiveContainer>
          <LineChart data={data.sensitivity} margin={{ top: 18, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid {...grid(ct)} />
            <XAxis dataKey="units_day" tickFormatter={(v) => num(v)} {...axis(ct)} />
            <YAxis width={48} domain={[axisMin(data.sensitivity.map((r) => r.bdt_per_unit)), "auto"]} tickFormatter={(v) => `৳${num(v)}`} {...axis(ct)} axisLine={false} />
            <Tooltip
              {...tooltip(ct)}
              formatter={(v: unknown, _n, item) => [`৳${num(v as number, 2)} per unit, ${plural((item.payload as { sites: number }).sites, "warehouse", "warehouses")}`, "Cost"]}
              labelFormatter={(l) => `${num(Number(l))} units a day`}
              isAnimationActive={false}
            />
            <Line dataKey="bdt_per_unit" name="Cost per unit" stroke={ct.main} strokeWidth={2} dot={false} label={endLabel(data.sensitivity.length - 1, "Cost per unit", ct.main)} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </ChartFrame>
      <Card title="Vendor quote status" aside="Prices marked quote needed are ranges or unknown until a vendor quotes">
        <div className="grid gap-4 2xl:grid-cols-2">
          <Table
            testId="quote-needed"
            head={["Cost item", "Value", "Used in this plan"]}
            rows={quoteNeeded.map((c) => [
              <span key="k" className="break-all font-mono text-xs">{c.key}</span>,
              <Num key="v" tag={c.tag} source={c.source} date={c.as_of}>{c.value != null ? `${num(c.value)} ${c.unit}` : c.value_min != null ? `${num(c.value_min)}–${num(c.value_max)} ${c.unit}` : `unknown (${c.unit})`}</Num>,
              usedKeys.has(c.key) ? <b key="u" className="text-rose-700">yes</b> : "no",
            ])}
          />
          <Table head={["Vendor", "Kind", "Status"]} rows={(vendors?.vendors ?? []).map((v) => [v.name, Array.isArray(v.kind) ? v.kind.join(", ") : v.kind, v.last_quote ? "quoted" : v.quote_status.replaceAll("_", " ")])} />
        </div>
      </Card>
      <p className="whitespace-pre-line text-xs text-slate-600">Simplifications: {data.simplifications}{"\n"}Distances between places: {data.distance_source}. Solver: {data.plan.method}, {data.plan.status}{data.plan.gap ? `, gap ${pct(data.plan.gap * 100, 2)}` : ""}.</p>
    </Page>
  );
}
