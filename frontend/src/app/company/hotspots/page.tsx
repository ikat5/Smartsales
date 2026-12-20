"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cellToBoundary } from "h3-js";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { api, waitForJob } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";
import { useUnits } from "@/lib/geo";
import { bdt, num } from "@/lib/format";
import { MapLegend } from "@/components/kit/map-legend";
import { Term } from "@/components/kit/term";
import { MapView, RAMP, nameLayer, ramp100, setLayer, fitTo } from "@/components/MapView";
import { Num, TagBadge } from "@/components/Tag";
import { Button, Card, DASH, ErrorBox, Loading, NeedsAnalysis, Notice, Page, ProductPicker, Table, Toggle } from "@/components/ui";

type Cells = { h3: string[]; potential: number[]; sales_value: number[]; sales_pct: number[]; combined: number[]; gi: string[]; opportunity: boolean[]; wholesale_outlier: boolean[] };
type UnitRow = { unit_id: string; pop: number; sales_value: number; opportunity_cells: number; hot_cells: number; potential: number; sales_pct: number };
type Top = { kind: string; rank: number; h3: string; lat: number; lon: number; potential: number; sales_value: number; sales_pct: number; gi: string; population: number; reasons: string[]; has_sales: boolean; pack_mix: string; label: string; locality: string; union_or_ward: string; upazila: string };
type Place = { rank: number; lat: number; lon: number; potential: number; shops_nearby: number; people_nearby: number; market_km: number | null; label: string; union_or_ward: string; upazila: string };
type Cluster = { cluster: number; shops: number; sales_value: number; lat: number; lon: number; label: string };
type Hot = {
  tag_potential: string; tag_sales: string; sales_basis: string; finished_at: string; layer: string;
  basis: "sales" | "starter"; locations: Place[];
  data: Cells | UnitRow[]; hotspots: Top[]; opportunities: Top[]; clusters: Cluster[];
  category: string; weights: Record<string, number>; default_weights: Record<string, number>; feature_labels: Record<string, string>; pack_mix_source: string;
};
type Layer = "cell" | "union_or_ward" | "upazila";
type Mode = "potential" | "sales_pct" | "combined" | "gi" | "opportunity";

const MODES: { value: Mode; label: string }[] = [
  { value: "potential", label: "Potential" },
  { value: "sales_pct", label: "Sales" },
  { value: "combined", label: "Combined" },
  { value: "gi", label: "Hot / cold spots" },
  { value: "opportunity", label: "Opportunities" },
];

function fill(mode: Mode, layer: Layer): unknown {
  if (mode === "gi") return layer === "cell" ? ["match", ["get", "gi"], "hot", "#dc2626", "cold", "#2563eb", "rgba(0,0,0,0)"] : ["step", ["get", "hot_cells"], "rgba(0,0,0,0)", 1, "#fca5a5", 5, "#ef4444", 20, "#b91c1c"];
  if (mode === "opportunity") return layer === "cell" ? ["case", ["get", "opportunity"], "#f97316", "rgba(0,0,0,0)"] : ["step", ["get", "opportunity_cells"], "rgba(0,0,0,0)", 1, "#fed7aa", 5, "#fb923c", 20, "#c2410c"];
  if (mode === "combined" && layer !== "cell") return ramp100("potential");
  return ramp100(mode);
}

function legend(mode: Mode) {
  if (mode === "gi") return [{ color: "#dc2626", label: "Hot spot (significant cluster of high values)", shape: "area" as const }, { color: "#2563eb", label: "Cold spot", shape: "area" as const }];
  if (mode === "opportunity") return [{ color: "#f97316", label: "High potential, low or no sales", shape: "area" as const }];
  return [{ color: RAMP[1], label: "Low, 0 to 40" }, { color: RAMP[2], label: "Medium, 40 to 60" }, { color: RAMP[3], label: "High, 60 to 80" }, { color: RAMP[4], label: "Top, 80 to 100" }].map((i) => ({ ...i, shape: "area" as const }));
}

export default function HotspotsPage() {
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

  useEffect(() => {
    setWeights(null);
    setPreview(null);
  }, [product]);
  useEffect(() => {
    if (data && !weights) setWeights({ ...data.weights });
  }, [data, weights]);

  const geo = useMemo((): GeoJSON.FeatureCollection | null => {
    if (!data || data.layer !== layer) return null; // data for another layer is still loading
    if (layer === "cell") {
      const c = data.data as Cells;
      const pv = preview ? new Map(preview.h3.map((h, i) => [h, preview.potential[i]])) : null;
      const ids = preview ? preview.h3 : c.h3;
      const idx = new Map(c.h3.map((h, i) => [h, i]));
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
      features: unitGeo.features.filter((f) => f.geometry).map((f) => ({ ...f, properties: { ...f.properties, ...(rows.get(f.properties.id) ?? {}) } })) as GeoJSON.Feature[],
    };
  }, [data, layer, unitGeo, preview]);

  const showMode: Mode = preview ? "potential" : mode;
  useEffect(() => {
    if (!map || !geo || !data) return;
    setLayer(map, "hs", geo, [
      { id: "hs-fill", type: "fill", paint: { "fill-color": fill(showMode, layer), "fill-opacity": 0.75 } },
      { id: "hs-line", type: "line", paint: { "line-color": "#64748b", "line-width": layer === "cell" ? 0 : 0.5 } },
    ]);
    const pts = (k: string, rows: { lon: number; lat: number }[], extra: (r: never) => object) => ({
      type: "FeatureCollection" as const,
      features: rows.map((r) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [r.lon, r.lat] }, properties: { k, ...extra(r as never) } })),
    });
    setLayer(map, "cl", pts("cluster", data.clusters, (r: Cluster) => ({ shops: r.shops, label: r.label })), [
      { id: "cl-c", type: "circle", paint: { "circle-radius": ["interpolate", ["linear"], ["get", "shops"], 5, 4, 60, 12], "circle-color": "rgba(124,58,237,0.25)", "circle-stroke-color": "#7c3aed", "circle-stroke-width": 1 } },
    ]);
    setLayer(map, "top", pts("top", [...data.hotspots.map((r) => ({ ...r, kind: "hotspot" })), ...(data.basis === "starter" ? data.locations.map((r) => ({ ...r, kind: "possible shop location" })) : data.opportunities)], (r: Top) => ({ rank: r.rank, kind: r.kind, label: r.label, name: [...new Set([r.union_or_ward, r.upazila])].filter(Boolean).join(", ") })), [
      { id: "top-c", type: "circle", paint: { "circle-radius": 6, "circle-color": ["match", ["get", "kind"], "hotspot", "#be123c", "#ea580c"], "circle-stroke-color": "#fff", "circle-stroke-width": 2 } },
      nameLayer("top-t"),
    ]);
  }, [map, geo, data, layer, showMode]);

  const onReady = useCallback((m: MLMap) => {
    setMap(m);
    m.on("click", (e: MapMouseEvent) => {
      const f = m.queryRenderedFeatures(e.point, { layers: ["top-c", "cl-c", "hs-fill"].filter((l) => m.getLayer(l)) })[0];
      if (!f) return;
      const p = f.properties as Record<string, unknown>;
      const html =
        f.layer.id === "top-c" ? `<b>#${p.rank} ${p.kind}</b><br/>${p.label}` :
        f.layer.id === "cl-c" ? `<b>Shop cluster</b> · ${p.shops} shops<br/>${p.label}` :
        `${p.name ? `<b>${p.name}</b><br/>` : ""}Potential ${num(Number(p.potential), 0)} / 100<br/>Sales rank ${num(Number(p.sales_pct ?? 0), 0)} / 100${p.gi ? `<br/>${p.gi === "not_significant" ? "Not a significant cluster" : `${p.gi} spot`}` : ""}`;
      import("maplibre-gl").then(({ Popup }) => new Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML(html).addTo(m));
    });
  }, []);

  useEffect(() => {
    if (map && data?.hotspots.length) fitTo(map, data.hotspots.map((h) => [h.lon, h.lat]), 30);
  }, [map, data?.hotspots]);

  const tp = data?.tag_potential;
  const ts = data?.tag_sales;
  const starter = data?.basis === "starter"; // no sales yet: potential only, plus possible shop locations
  const modes = MODES.filter((m) => !(starter && ["sales_pct", "combined", "opportunity"].includes(m.value)) && (layer === "cell" || (m.value !== "sales_pct" && m.value !== "combined")));
  const topTable = (rows: Top[], id: string) => (
    <Table
      testId={id}
      head={["#", "Where", "Potential", "Sales", "Why", "Pack mix"]}
      rows={rows.map((r) => [
        r.rank,
        <span key="w" className="text-sm">{r.label}</span>,
        <Num key="p" tag={tp} source="Potential score from public area data and hotspot weights" date={data?.finished_at}>{num(r.potential)}</Num>,
        r.has_sales ? <Num key="s" tag={ts} source={`Sales, ${data?.sales_basis}`}>{r.sales_value > 0 ? bdt(r.sales_value) : "none yet"}</Num> : <span key="s" className="text-xs text-slate-500">potential only</span>,
        <ul key="r" className="list-disc space-y-0.5 pl-4 text-xs text-slate-700">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>,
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
      </Card>
      {error && <ErrorBox error={error} />}
      {starter && <Notice>Estimate without sales data: potential comes from population, income, age, weather and the shops already there. Upload your sales and run the analysis again to check it against what you sell.</Notice>}
      {!data && !error && !notFound && <Loading what="Loading hotspots" />}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={preview ? "Preview: potential with your weights" : "Map"} aside={<>Potential <TagBadge tag={tp} source="Public area data + weights" date={data?.finished_at} /> · Sales <TagBadge tag={ts} source={data?.sales_basis} /></>}>
          <MapView onReady={onReady} className="h-[460px]" label="Map of hotspots. The top places are listed in the tables below" />
          <MapLegend title={`Map key: colour shows ${MODES.find((m) => m.value === showMode)?.label.toLowerCase()}`} items={[...legend(showMode), { color: "#be123c", label: "Top hotspot, one of the best places to sell" }, { color: "#ea580c", label: starter ? "Possible shop location" : "Top opportunity" }, ...(starter ? [] : [{ color: "#7c3aed", label: "Shop cluster" }])]} />
          <p className="mt-1 text-xs text-slate-500">The name beside a dot is its union or ward, then its upazila; zoom in to see every name. Tap a cell, dot or circle for details. Sales basis: {data?.sales_basis}.</p>
        </Card>
        {data && weights && (
          <Card title="Weights" aside={`Category: ${data.category}`}>
            <p className="mb-3 text-xs text-slate-600">How much each factor counts toward potential. Negative = less is better.</p>
            <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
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
          </Card>
        )}
      </div>
      {data && (
        <>
          {starter && (
            <Card title={`Possible shop locations (${data.locations.length})`} aside="Best areas for your whole range where shops already trade, at least 3 km apart">
              <Table
                testId="shop-locations"
                head={["#", "Where", "Potential", "Shops around", "People around", "Nearest market", "Map"]}
                rows={data.locations.map((r) => [
                  r.rank,
                  r.label,
                  <Num key="p" tag={tp} source="Mean potential over all products" date={data.finished_at}>{num(r.potential)}</Num>,
                  num(r.shops_nearby),
                  num(r.people_nearby),
                  r.market_km == null ? "–" : `${num(r.market_km, 1)} km`,
                  <a key="m" className="text-teal-800 underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${r.lat},${r.lon}`}>Open</a>,
                ])}
              />
              <p className="mt-2 text-xs text-slate-500">Around = this hexagon and the six next to it (about 1 km). A starting list for a field visit: rent, empty shops and rivals&apos; brands are not in the data.</p>
            </Card>
          )}
          <Card title="Top 20 hotspots" aside="Best places to sell this product now">{topTable(data.hotspots, "top-hotspots")}</Card>
          {!starter && <Card title="Top 10 opportunities" aside="High potential but low or no sales: places to open">{data.opportunities.length ? topTable(data.opportunities, "top-opportunities") : <p className="text-sm text-slate-500">No opportunity cells for this product.</p>}</Card>}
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
