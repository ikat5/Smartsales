"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cellToBoundary, cellToLatLng } from "h3-js";
import type { Map as MLMap } from "maplibre-gl";
import { api, waitForJob } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";
import { useUnits } from "@/lib/geo";
import { bdt, num } from "@/lib/format";
import { MapLegend } from "@/components/kit/map-legend";
import { Term } from "@/components/kit/term";
import { markFor, SUPPLY_LABEL, areaOptions, dealerCard, dealerFeatures, depotCard, depotFeatures, esc, fc, inArea, inGeometry, shopCard, shopFeatures, spotCard, type MarkPalette, type Net, type Supply } from "@/lib/supply";
import { HotspotIntelligence, type Intelligence } from "@/components/HotspotIntelligence";
import { MapView, rampFor, nameLayer, popupCards, ramp100, setFactories, setLayer, setPoints, fitTo } from "@/components/MapView";
import { useTheme } from "@/lib/theme";
import { Num, TagBadge } from "@/components/Tag";
import { Button, Card, DASH, Details, ErrorBox, Loading, NeedsAnalysis, Notice, Page, ProductPicker, Select, Table, Toggle } from "@/components/ui";

type Cells = { h3: string[]; potential: number[]; sales_value: number[]; sales_pct: number[]; combined: number[]; gi: string[]; opportunity: boolean[]; wholesale_outlier: boolean[] };
type UnitRow = { unit_id: string; pop: number; sales_value: number; opportunity_cells: number; hot_cells: number; potential: number; sales_pct: number };
type Top = { kind: string; rank: number; h3: string; lat: number; lon: number; potential: number; sales_value: number; sales_pct: number; gi: string; population: number; reasons: string[]; has_sales: boolean; pack_mix: string; label: string; locality: string; union_or_ward: string; upazila: string; district?: string; supply?: Supply };
type Place = { rank: number; lat: number; lon: number; potential: number; shops_nearby: number; people_nearby: number; market_km: number | null; label: string; locality?: string; union_or_ward: string; upazila: string; district?: string; supply?: Supply };
type Cluster = { cluster: number; shops: number; sales_value: number; lat: number; lon: number; label: string };
type Hot = {
  tag_potential: string; tag_sales: string; sales_basis: string; finished_at: string; layer: string;
  basis: "sales" | "starter"; locations: Place[];
  data: Cells | UnitRow[]; hotspots: Top[]; opportunities: Top[]; clusters: Cluster[];
  intelligence?: Intelligence;
  category: string; weights: Record<string, number>; default_weights: Record<string, number>; feature_labels: Record<string, string>; pack_mix_source: string;
};
type Layer = "cell" | "union_or_ward" | "upazila";
type Show = "hotspots" | "opportunities" | "shops" | "dealers" | "factory" | "clusters";
type Mode = "potential" | "sales_pct" | "combined" | "gi" | "opportunity";

const SHOW: [Show, string][] = [["hotspots", "Top hotspots"], ["opportunities", "New opportunities"], ["shops", "Shops"], ["dealers", "Dealers"], ["factory", "Factory"], ["clusters", "Sales clusters"]];
const cellIn = (h: string, shapes: GeoJSON.Geometry[]) => { const [lat, lon] = cellToLatLng(h); return shapes.some((g) => inGeometry(lon, lat, g)); };

const MODES: { value: Mode; label: string }[] = [
  { value: "potential", label: "Potential" },
  { value: "sales_pct", label: "Sales" },
  { value: "combined", label: "Combined" },
  { value: "gi", label: "Hot / cold spots" },
  { value: "opportunity", label: "Opportunities" },
];

function fill(mode: Mode, layer: Layer, mark: MarkPalette): unknown {
  if (mode === "gi") return layer === "cell" ? ["match", ["get", "gi"], "hot", mark.hotspot, "cold", mark.shop, "rgba(0,0,0,0)"] : ["step", ["get", "hot_cells"], "rgba(0,0,0,0)", 1, "#fca5a5", 5, "#ef4444", 20, "#b91c1c"];
  if (mode === "opportunity") return layer === "cell" ? ["case", ["get", "opportunity"], mark.opportunity, "rgba(0,0,0,0)"] : ["step", ["get", "opportunity_cells"], "rgba(0,0,0,0)", 1, "#fed7aa", 5, "#fb923c", 20, "#c2410c"];
  if (mode === "combined" && layer !== "cell") return ramp100("potential");
  return ramp100(mode);
}

function legend(mode: Mode, mark: MarkPalette, RAMP: readonly string[]) {
  if (mode === "gi") return [{ color: mark.hotspot, label: "Hot spot (significant cluster of high values)", shape: "area" as const }, { color: mark.shop, label: "Cold spot", shape: "area" as const }];
  if (mode === "opportunity") return [{ color: mark.opportunity, label: "High potential, low or no sales", shape: "area" as const }];
  return [{ color: RAMP[1], label: "Low, 0 to 40" }, { color: RAMP[2], label: "Medium, 40 to 60" }, { color: RAMP[3], label: "High, 60 to 80" }, { color: RAMP[4], label: "Top, 80 to 100" }].map((i) => ({ ...i, shape: "area" as const }));
}

export default function HotspotsPage() {
  const theme = useTheme(), mark = markFor(theme);
  const products = useApi<{ id: number; name: string }[]>("/engines/products").data;
  const [pid] = useProduct(); // 0 = all: hotspots are per product, so the first product is shown
  const [layer, setLayerKind] = useState<Layer>("cell");
  const [mode, setMode] = useState<Mode>("potential");
  const product = (pid && products?.some((p) => p.id === pid) ? pid : products?.[0]?.id) ?? null;
  const { data, error, reload, notFound } = useApi<Hot>(product ? `/engines/hotspots?product_id=${product}&layer=${layer}` : null);
  const unitGeo = useUnits(layer === "upazila" ? "upazila" : "union_or_ward", true).data;
  const [map, setMap] = useState<MLMap | null>(null);
  const [weights, setWeights] = useState<Record<string, number> | null>(null);
  const [preview, setPreview] = useState<{ h3: string[]; potential: number[] } | null>(null);
  const [job, setJob] = useState<string | null>(null);
  const net = useApi<Net>("/trade/supply-map").data;
  const [show, setShow] = useState<Record<Show, boolean>>({ hotspots: true, opportunities: true, shops: true, dealers: true, factory: true, clusters: false });
  const [district, setDistrict] = useState("");
  const [upazila, setUpazila] = useState("");
  const [minPot, setMinPot] = useState(0);
  const [cover, setCover] = useState<Supply["type"] | "">("");
  const upGeo = useUnits("upazila", true).data;
  const cityGeo = useUnits("city_corporation", true).data; // the wards of the city belong to no upazila
  const distList = useUnits("district").data;

  useEffect(() => {
    setWeights(null);
    setPreview(null);
  }, [product]);
  useEffect(() => {
    if (data && !weights) setWeights({ ...data.weights });
  }, [data, weights]);

  // names of the area filters: every upazila of the division, with its district
  const areas = useMemo(() => {
    const d = new Map((distList?.features ?? []).map((f) => [f.properties.id, f.properties.name]));
    return [...(upGeo?.features ?? []), ...(cityGeo?.features ?? [])].map((f) => ({ upazila: f.properties.name, district: d.get(f.properties.district_id ?? "") ?? null, id: f.properties.id, districtId: f.properties.district_id, shape: f.geometry }));
  }, [upGeo, cityGeo, distList]);
  const chosen = useMemo(() => (district || upazila ? areas.filter((a) => inArea(a, district, upazila)) : null), [areas, district, upazila]);
  const spots = useMemo(() => {
    const keep = <T extends Top | Place>(rows: T[] | undefined, byCover: boolean) => (rows ?? []).filter((r) => inArea(r, district, upazila) && r.potential >= minPot && (!byCover || !cover || r.supply?.type === cover));
    return { hotspots: keep(data?.hotspots, false), opportunities: keep(data?.opportunities, true), locations: keep(data?.locations, true) };
  }, [data, district, upazila, minPot, cover]);
  const seen = useMemo(() => net?.shops && { ...net, shops: net.shops.filter((s) => inArea(s, district, upazila)), dealers: net.dealers.filter((d) => inArea(d, district, upazila)) }, [net, district, upazila]);

  const geo = useMemo((): GeoJSON.FeatureCollection | null => {
    if (!data || data.layer !== layer) return null; // data for another layer is still loading
    if (layer === "cell") {
      const c = data.data as Cells;
      const pv = preview ? new Map(preview.h3.map((h, i) => [h, preview.potential[i]])) : null;
      const idx = new Map(c.h3.map((h, i) => [h, i]));
      const shapes = chosen?.flatMap((a) => a.shape ?? []);
      const ids = (preview ? preview.h3 : c.h3).filter((h) => (pv ? pv.get(h)! : c.potential[idx.get(h)!]) >= minPot && (!shapes || cellIn(h, shapes)));
      return {
        type: "FeatureCollection",
        features: ids.map((h) => {
          const i = idx.get(h);
          return {
            type: "Feature",
            geometry: { type: "Polygon", coordinates: [cellToBoundary(h, true)] },
            properties: {
              h3: h,
              potential: pv ? pv.get(h) : c.potential[i!],
              sales_pct: i === undefined ? 0 : c.sales_pct[i],
              sales_value: i === undefined ? 0 : c.sales_value[i],
              combined: i === undefined ? 0 : c.combined[i],
              gi: i === undefined ? "" : c.gi[i],
              opportunity: i === undefined ? false : c.opportunity[i],
            },
          };
        }),
      };
    }
    if (!unitGeo) return null;
    const rows = new Map((data.data as UnitRow[]).map((r) => [r.unit_id, r]));
    return {
      type: "FeatureCollection",
      features: unitGeo.features.filter((f) => f.geometry && (rows.get(f.properties.id)?.potential ?? 0) >= minPot && (!chosen || chosen.some((a) => a.id === (layer === "upazila" ? f.properties.id : f.properties.upazila_id)))).map((f) => ({ ...f, properties: { ...f.properties, ...(rows.get(f.properties.id) ?? {}) } })) as GeoJSON.Feature[],
    };
  }, [data, layer, unitGeo, preview, chosen, minPot]);

  const showMode: Mode = preview ? "potential" : mode;
  useEffect(() => {
    if (!map || !geo || !data) return;
    setLayer(map, "hs", geo, [
      { id: "hs-fill", type: "fill", paint: { "fill-color": fill(showMode, layer, mark), "fill-opacity": 0.75 } },
      { id: "hs-line", type: "line", paint: { "line-color": mark.depot, "line-width": layer === "cell" ? 0 : 0.5 } },
    ]);
    const pts = (k: string, rows: { lon: number; lat: number }[], extra: (r: never) => object) => ({
      type: "FeatureCollection" as const,
      features: rows.map((r) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [r.lon, r.lat] }, properties: { k, ...extra(r as never) } })),
    });
    setLayer(map, "cl", pts("cluster", show.clusters ? data.clusters : [], (r: Cluster) => ({ shops: r.shops, label: r.label })), [
      { id: "cl-c", type: "circle", paint: { "circle-radius": ["interpolate", ["linear"], ["get", "shops"], 5, 6, 60, 16], "circle-color": "rgba(15,118,110,0.2)", "circle-stroke-color": mark.chain, "circle-stroke-width": 2 } },
    ]);
    setPoints(map, "shops", shopFeatures((show.shops && seen?.shops) || []), mark.shop, { r: 5 });
    setPoints(map, "dealers", dealerFeatures((show.dealers && seen?.dealers) || []), mark.dealer, { r: 8, namesFrom: 10 });
    setFactories(map, "factory", show.factory && seen ? depotFeatures(seen as Net) : fc([]));
    const name = (r: Top | Place) => [...new Set([r.union_or_ward, r.upazila])].filter(Boolean).join(", ");
    const found = data.basis === "starter" ? spots.locations : spots.opportunities;
    setLayer(map, "top", pts("top", [...(show.hotspots ? spots.hotspots.map((r) => ({ ...r, list: "hotspots" })) : []), ...(show.opportunities ? found.map((r) => ({ ...r, list: "found" })) : [])], (r: Top & { list: string }) => ({ rank: r.rank, list: r.list, name: name(r) })), [
      { id: "top-c", type: "circle", paint: { "circle-radius": 8, "circle-color": ["match", ["get", "list"], "hotspots", mark.hotspot, mark.opportunity], "circle-stroke-color": "#fff", "circle-stroke-width": 2 } },
      { ...nameLayer("top-t"), minzoom: 8.5 },
    ]);
  }, [map, geo, data, layer, showMode, show, seen, spots, mark]);

  // the cards read the latest data through this ref, because the map's listeners are added once
  const pname = products?.find((p) => p.id === product)?.name ?? "this product";
  const cards = useRef<Parameters<typeof popupCards>[1]>(() => ({}));
  cards.current = () => ({
    "top-c": (p) => {
      const hot = p.list === "hotspots", starterList = data?.basis === "starter";
      const t = (hot ? data?.hotspots : starterList ? data?.locations : data?.opportunities)?.find((x) => x.rank === p.rank);
      return t ? spotCard(t, hot ? "Top hotspot" : starterList ? "Possible shop location" : "New opportunity", hot || !starterList ? pname : "Your whole range") : null;
    },
    "dealers-c": (p) => { const d = net?.dealers.find((x) => x.id === p.id); return d && net ? dealerCard(d, net) : null; },
    "factory-c": (p) => (net ? depotCard([net.factory, ...net.depots][Number(p.i)]) : null),
    "shops-c": (p) => { const x = net?.shops.find((q) => q.id === p.id); return x && net ? shopCard(x, net) : null; },
    "cl-c": (p) => `<b>Sales cluster</b> · ${num(Number(p.shops))} shops<br/>${esc(p.label)}`,
    "hs-fill": (p) => `${p.name ? `<b>${esc(p.name)}</b><br/>` : ""}Potential ${num(Number(p.potential), 0)} / 100<br/>Sales rank ${num(Number(p.sales_pct ?? 0), 0)} / 100${p.gi ? `<br/>${p.gi === "not_significant" ? "Not a significant cluster" : `${esc(p.gi)} spot`}` : ""}`,
  });
  const onReady = useCallback((m: MLMap) => { setMap(m); popupCards(m, () => cards.current()); }, []);

  useEffect(() => {
    if (!map) return;
    const ring = (g: GeoJSON.Geometry | null) => (g?.type === "Polygon" ? g.coordinates[0] : g?.type === "MultiPolygon" ? g.coordinates.flatMap((x) => x[0]) : []) as [number, number][];
    const area = chosen?.flatMap((a) => ring(a.shape)) ?? [];
    if (area.length) fitTo(map, area, 20);
    else if (data?.hotspots.length) fitTo(map, data.hotspots.map((h) => [h.lon, h.lat]), 30);
  }, [map, data?.hotspots, chosen]);

  const tp = data?.tag_potential;
  const ts = data?.tag_sales;
  const starter = data?.basis === "starter"; // no sales yet: potential only, plus possible shop locations
  const modes = MODES.filter((m) => !(starter && ["sales_pct", "combined", "opportunity"].includes(m.value)) && (layer === "cell" || (m.value !== "sales_pct" && m.value !== "combined")));
  const topTable = (rows: Top[], id: string) => (
    <Table
      testId={id}
      head={["#", "Where", "Potential", "Sales", "Why", "How to supply it", "Pack mix"]}
      rows={rows.map((r) => [
        r.rank,
        <span key="w" className="text-sm">{r.label}</span>,
        <Num key="p" tag={tp} source="Potential score from public area data and hotspot weights" date={data?.finished_at}>{num(r.potential)}</Num>,
        r.has_sales ? <Num key="s" tag={ts} source={`Sales, ${data?.sales_basis}`}>{r.sales_value > 0 ? bdt(r.sales_value) : "none yet"}</Num> : <span key="s" className="text-xs text-slate-500">potential only</span>,
        <ul key="r" className="list-disc space-y-0.5 pl-4 text-xs text-slate-700">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>,
        <span key="d" className="block min-w-48 text-xs text-slate-700">{r.supply ? <><b>{SUPPLY_LABEL[r.supply.type]}</b><br />{r.supply.advice}</> : "–"}</span>,
        <span key="m">{r.pack_mix}<TagBadge tag="estimated" source={data?.pack_mix_source} /></span>,
      ])}
    />
  );

  if (notFound || (products && !products.length)) return <Page title="Hotspots" back={DASH} icon="fire"><NeedsAnalysis what="hotspots" withoutSales /></Page>;

  return (
    <Page
      title="Hotspots"
      back={DASH}
      icon="fire"
      intro={<>Where each product should sell best. <Term word="Hotspot">Hotspot</Term> potential comes from population, age, income, students and weather; it is then checked against your sales. Darker green on the map means more potential.</>}
      ready={(!!data && !!geo) || notFound}
      summary={data && data.hotspots[0] && (
        <>
          <p>Best place to sell <b>{products?.find((p) => p.id === product)?.name ?? "this product"}</b>: <b>{data.hotspots[0].label}</b>{data.hotspots[0].reasons[0] ? ` (${data.hotspots[0].reasons[0].toLowerCase()})` : ""}.</p>
          {starter && data.locations[0] && <p>Best possible shop location for your whole range: <b>{data.locations[0].label}</b>, with {num(data.locations[0].shops_nearby)} shops and about {num(data.locations[0].people_nearby)} people around it.</p>}
          {!starter && data.opportunities[0] && <p>Biggest missed chance: <b>{data.opportunities[0].label}</b>, with high potential but {data.opportunities[0].has_sales ? "low sales" : "no sales yet"}. It is worth a visit or a new shop.</p>}
          <p>{data.hotspots.length} top places and {starter ? `${data.locations.length} possible shop locations` : `${data.opportunities.length} opportunities`} are listed below.</p>
        </>
      )}
    >
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64"><ProductPicker allowAll={false} /></div>
          <div><div className="mb-1 text-sm font-medium text-slate-700">View by</div><Toggle label="View by" value={layer} onChange={setLayerKind} options={[{ value: "cell", label: "Small hexagons" }, { value: "union_or_ward", label: "Union / ward" }, { value: "upazila", label: "Upazila" }]} testId="layer" /></div>
          <div><div className="mb-1 text-sm font-medium text-slate-700">Colour by</div><Toggle label="Colour by" value={mode} onChange={setMode} options={modes} testId="mode" /></div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select label="District" value={district} onChange={(v) => { setDistrict(v); setUpazila(""); }} options={areaOptions(areas, "").districts} testId="district" />
          <Select label="Upazila" value={upazila} onChange={setUpazila} options={areaOptions(areas, district).upazilas} testId="upazila" />
          <Select label="Market potential" value={minPot} onChange={setMinPot} options={[{ value: 0, label: "All" }, { value: 40, label: "Medium or better, 40 and up" }, { value: 60, label: "High or better, 60 and up" }, { value: 80, label: "Top only, 80 and up" }]} testId="min-potential" />
          <Select label="Supply of opportunities" value={cover} onChange={setCover} options={[{ value: "", label: "All opportunities" }, ...(Object.keys(SUPPLY_LABEL) as Supply["type"][]).map((k) => ({ value: k, label: SUPPLY_LABEL[k] }))]} testId="cover" />
        </div>
      </Card>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {starter && <Notice>Estimate without sales data: potential comes from population, income, age, weather and the shops already there. Upload your sales and run the analysis again to check it against what you sell.</Notice>}
      {!data && !error && !notFound && <Loading what="Loading hotspots" />}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={preview ? "Preview: potential with your weights" : "Map"} aside={<>Potential <TagBadge tag={tp} source="Public area data + weights" date={data?.finished_at} /> · Sales <TagBadge tag={ts} source={data?.sales_basis} /></>}>
          <fieldset className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700" data-testid="show">
            <legend className="sr-only">Show on the map</legend>
            {SHOW.filter(([k]) => !(starter && k === "clusters")).map(([k, word]) => (
              <label key={k} className="inline-flex min-h-9 items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-teal-700" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} />{starter && k === "opportunities" ? "Possible shop locations" : word}</label>
            ))}
          </fieldset>
          <MapView onReady={onReady} className="h-[460px]" label="Map of hotspots, shops and dealers. The top places are listed in the tables below" />
          <MapLegend title={`Map key: colour shows ${MODES.find((m) => m.value === showMode)?.label.toLowerCase()}`} items={[...legend(showMode, mark, rampFor(theme)), { color: mark.hotspot, label: "Top hotspot, one of the best places to sell" }, { color: mark.opportunity, label: starter ? "Possible shop location" : "New opportunity" }, { color: mark.shop, label: "Your shop" }, { color: mark.dealer, label: "Dealer (place from their address)" }, { color: mark.factory, label: "Factory", shape: "factory" as const }, ...(net?.depots?.length ? [{ color: mark.depot, label: "Planned warehouse, not built yet", shape: "factory" as const }] : []), ...(show.clusters && !starter ? [{ color: mark.chain, label: "Sales cluster", shape: "ring" as const }] : [])]} />
          {net?.dealers && !net.dealers.length && <div className="mt-2"><Notice>No dealer is recorded yet, so the map has no dealer markers. Add dealers on the Trade page to see who can supply each opportunity.</Notice></div>}
          <p className="mt-1 text-xs text-slate-500">The name beside a dot is its union or ward, then its upazila; zoom in to see every name. A dot with a number is a group: click it to zoom in. Point at or tap a marker or cell for details. Sales basis: {data?.sales_basis}.</p>
        </Card>
        {data && weights && (
          <HotspotIntelligence info={data.intelligence ?? { features: [], sales_used: !starter, method: "" }} category={data.category} product={pname} salesTag={ts} salesBasis={data.sales_basis}>
            <Details summary="Change the weights (advanced)">
            <p className="mb-3 text-xs text-slate-600">How much each factor counts toward potential. Negative = less is better.</p>
            <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
              {Object.entries(data.feature_labels).map(([k, label]) => (
                <label key={k} className="block text-xs">
                  <span className="flex justify-between"><span>{label}</span><span className="font-mono">{(weights[k] ?? 0).toFixed(2)}</span></span>
                  <input type="range" min={-0.5} max={0.5} step={0.05} value={weights[k] ?? 0} className="w-full accent-teal-700" onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })} aria-label={label} />
                </label>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                testId="preview"
                onClick={async () => {
                  const w = Object.fromEntries(Object.entries(weights).filter(([, v]) => v !== 0));
                  const r = await api<{ h3: string[]; potential: number[] }>("/engines/hotspots/preview", { method: "POST", json: { product_id: product, weights: w } });
                  setLayerKind("cell");
                  setPreview(r);
                }}
              >
                Preview
              </Button>
              <Button kind="secondary" onClick={() => { setWeights({ ...data.default_weights }); setPreview(null); }}>Reset</Button>
              <Button
                kind="secondary"
                disabled={!!job}
                onClick={async () => {
                  const w = Object.fromEntries(Object.entries(weights).filter(([, v]) => v !== 0));
                  const r = await api<{ job_id: string }>("/engines/hotspots/run", { method: "POST", json: { params: { weights: { [data.category]: w } } } });
                  setJob(r.job_id);
                  await waitForJob(r.job_id);
                  setJob(null);
                  setPreview(null);
                  reload();
                }}
              >
                {job ? "Running…" : "Save and rerun"}
              </Button>
            </div>
            {preview && <Notice>Preview shows potential only. Hot spots, clusters and the top lists change after a rerun.</Notice>}
            </Details>
          </HotspotIntelligence>
        )}
      </div>
      {data && (
        <>
          {starter && (
            <Card title={`Possible shop locations (${spots.locations.length})`} aside="Best areas for your whole range where shops already trade, at least 3 km apart">
              <Table
                testId="shop-locations"
                head={["#", "Where", "Potential", "Shops around", "People around", "Nearest market", "How to supply it", "Map"]}
                rows={spots.locations.map((r) => [
                  r.rank,
                  r.label,
                  <Num key="p" tag={tp} source="Mean potential over all products" date={data.finished_at}>{num(r.potential)}</Num>,
                  num(r.shops_nearby),
                  num(r.people_nearby),
                  r.market_km == null ? "–" : `${num(r.market_km, 1)} km`,
                  <span key="d" className="block min-w-48 text-xs text-slate-700">{r.supply ? <><b>{SUPPLY_LABEL[r.supply.type]}</b><br />{r.supply.advice}</> : "–"}</span>,
                  <a key="m" className="text-teal-800 underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${r.lat},${r.lon}`}>Open</a>,
                ])}
              />
              <p className="mt-2 text-xs text-slate-500">Around = this hexagon and the six next to it (about 1 km). A starting list for a field visit: rent, empty shops and rivals&apos; brands are not in the data.</p>
            </Card>
          )}
          <Card title="Top 20 hotspots" aside="Best places to sell this product now">{spots.hotspots.length ? topTable(spots.hotspots, "top-hotspots") : <p className="text-sm text-slate-600">No top hotspot matches these filters.</p>}</Card>
          {!starter && <Card title="Top 10 opportunities" aside="High potential but low or no sales: places to open">{spots.opportunities.length ? topTable(spots.opportunities, "top-opportunities") : <p className="text-sm text-slate-600">{data.opportunities.length ? "No opportunity matches these filters." : "No opportunity cells for this product."}</p>}</Card>}
          {!starter && <Card title={`Shop clusters (${data.clusters.length})`} aside="Groups of selling shops found by HDBSCAN, weighted by sales">
            <Table head={["Cluster", "Shops", "Sales", "Near"]} rows={[...data.clusters].sort((a, b) => b.sales_value - a.sales_value).slice(0, 10).map((c) => [c.cluster + 1, c.shops, <Num key="v" tag={ts} source={data.sales_basis}>{bdt(c.sales_value)}</Num>, c.label])} />
            {data.clusters.length > 10 && <p className="mt-1 text-xs text-slate-500">Top 10 by sales shown; all clusters are on the map.</p>}
          </Card>}
          <p className="text-xs text-slate-600">Area features come from BBS Census 2022, Meta population maps, Flowminder income estimates, OpenStreetMap and NASA POWER weather. See About the data.</p>
        </>
      )}
    </Page>
  );
}
