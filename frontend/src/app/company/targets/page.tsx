"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { api, download } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";
import { useUnits, zoneNames } from "@/lib/geo";
import { colourFor } from "@/lib/palette";
import { markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { bdt, num, pct } from "@/lib/format";
import { MapLegend } from "@/components/kit/map-legend";
import { Figure } from "@/components/kit/figure";
import { StatusPill } from "@/components/kit/status-pill";
import { MapView, setLayer } from "@/components/MapView";
import { Num, TagBadge } from "@/components/Tag";
import { Bar, Button, Card, DASH, ErrorBox, Loading, NeedsAnalysis, Notice, Page, ProductPicker, Select, Stat, Table } from "@/components/ui";

type Shop = { shop_id: number; tier: string; zone: string; territory_id: string | null; target_units: number; target_value: number; recent_value_week: number; visits_per_month: number; skus: number; suggested_lines: { product_id: number; sku: string; peer_carry_pct: number }[]; lon: number; lat: number; shop_type: string; union_or_ward_id: string };
type Terr = { territory_id: string; zone: string; name: string; shops: number; shops_A: number; shops_B: number; visits_month: number; work_minutes: number; travel_minutes: number; target_value_month: number; workload_pct_of_month: number; productive_call_pct: number; productive_call_pct_target: number; lines_per_call: number; lines_per_call_target: number; base_lon: number; base_lat: number };
type HC = { level: string; unit_id: string; A: number; B: number; C: number; fte: number; salesmen: number; supervisors: number | null };
type Targets = {
  tag: string;
  summary: { tier_counts: Record<string, number>; salesmen: number; supervisors: number; field_cost_month_bdt: number; revenue_month_bdt: number; field_cost_pct_of_revenue: number; allocation_status: Record<string, number>; territory: Record<string, { status: string; max_dev_from_mean_pct: number; tolerance: number }>; kpi_source: string; travel_times: string };
  headcount: HC[]; territories: Terr[]; shops: { items: Shop[]; total: number };
  product: { product_id: number; shops: number; target_units_month: number; target_value_month: number; by_territory: Record<string, number> } | null;
  tiers: Tier[];
};
type Tier = { tier: string; name: string; visits_per_month: number; rule: string; action: string };
const TIER_STYLE: Record<string, string> = { A: "bg-blue-100 text-blue-900", B: "bg-sky-50 text-sky-800", C: "bg-slate-100 text-slate-600" };
type NewShopOut = { neighbours: number[]; neighbour_km_max: number; full_month_units: Record<string, number>; ramp: { month: number; share: number; units: Record<string, number> }[]; hotspot_factor?: Record<string, number> };

const PAGE = 25;

export default function TargetsPage() {
  const theme = useTheme(), mark = markFor(theme);
  const [pid] = useProduct();
  const { data, error, notFound, reload } = useApi<Targets>(`/engines/targets?page_size=5000${pid ? `&product_id=${pid}` : ""}`);
  const products = useApi<{ id: number; name: string }[]>("/products").data;
  const zn = zoneNames(useUnits("district").data);
  const [terr, setTerr] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [map, setMap] = useState<MLMap | null>(null);
  const [pin, setPin] = useState<{ lat: number; lon: number } | null>(null);
  const [shopType, setShopType] = useState<string>("");
  const [ns, setNs] = useState<NewShopOut | null>(null);
  const [nsErr, setNsErr] = useState<string | null>(null);
  const pname = useMemo(() => Object.fromEntries((products ?? []).map((p) => [String(p.id), p.name])), [products]);
  const colours = useMemo(() => colourFor((data?.territories ?? []).map((t) => t.territory_id), theme), [data, theme]);
  const shops = useMemo(() => (data?.shops.items ?? []).filter((s) => terr === "all" || s.territory_id === terr), [data, terr]);
  const types = useMemo(() => [...new Set((data?.shops.items ?? []).map((s) => s.shop_type).filter(Boolean))].sort(), [data]);

  useEffect(() => {
    if (!map || !data) return;
    setLayer(map, "shops", {
      type: "FeatureCollection",
      features: data.shops.items.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { id: s.shop_id, c: s.territory_id ? colours[s.territory_id] : mark.other, tier: s.tier, t: s.territory_id ?? "via wholesaler", v: Math.round(s.target_value) } })),
    }, [{ id: "shops-c", type: "circle", paint: { "circle-radius": ["match", ["get", "tier"], "A", 4, "B", 3, 2], "circle-color": ["get", "c"], "circle-opacity": 0.85, "circle-stroke-width": 0 } }]);
    setLayer(map, "bases", {
      type: "FeatureCollection",
      features: data.territories.map((t) => ({ type: "Feature", geometry: { type: "Point", coordinates: [t.base_lon, t.base_lat] }, properties: { c: colours[t.territory_id], name: t.name } })),
    }, [{ id: "bases-c", type: "circle", paint: { "circle-radius": 7, "circle-color": ["get", "c"], "circle-stroke-color": mark.factory, "circle-stroke-width": 2 } }]);
  }, [map, data, colours, mark]);
  useEffect(() => {
    if (!map) return;
    setLayer(map, "pin", { type: "FeatureCollection", features: pin ? [{ type: "Feature", geometry: { type: "Point", coordinates: [pin.lon, pin.lat] }, properties: {} }] : [] },
      [{ id: "pin-c", type: "circle", paint: { "circle-radius": 8, "circle-color": mark.factory, "circle-stroke-color": "#fde047", "circle-stroke-width": 3 } }]);
  }, [map, pin, mark]);

  const onReady = useCallback((m: MLMap) => {
    setMap(m);
    m.on("click", (e: MapMouseEvent) => {
      const f = m.queryRenderedFeatures(e.point, { layers: ["shops-c", "bases-c"].filter((l) => m.getLayer(l)) })[0];
      if (f) {
        const p = f.properties as Record<string, unknown>;
        const html = f.layer.id === "bases-c" ? `<b>Salesman base</b><br/>${p.name}` : `<b>Shop ${p.id}</b> · tier ${p.tier}<br/>Territory ${p.t}<br/>Target ${bdt(Number(p.v))}/month`;
        import("maplibre-gl").then(({ Popup }) => new Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML(html).addTo(m));
      } else setPin({ lat: +e.lngLat.lat.toFixed(5), lon: +e.lngLat.lng.toFixed(5) });
    });
  }, []);

  const head = { title: "Targets & salesmen", back: DASH, icon: "users" as const };
  if (notFound) return <Page {...head}><NeedsAnalysis what="targets" /></Page>;
  if (error) return <Page {...head}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data) return <Page {...head} ready={false}><Loading what="Loading targets" /></Page>;
  const s = data.summary;
  const tag = data.tag;
  const src = "Targets engine: forecast split across shops by potential";
  const zonesHC = data.headcount.filter((h) => h.level === "zone");
  const div = data.headcount.find((h) => h.level === "division");
  const rows = shops.slice((page - 1) * PAGE, page * PAGE);
  const tierOf = Object.fromEntries((data.tiers ?? []).map((t) => [t.tier, t]));
  const terrName = Object.fromEntries(data.territories.map((t) => [t.territory_id, t.name]));
  const prodName = pid ? pname[String(pid)] : null;

  return (
    <Page
      {...head}
      intro="A monthly target for every shop, how many salesmen and supervisors you need, and a fair territory for each salesman. Tap the map to estimate a target for a new shop."
      ready
      summary={
        <>
          <p>You need <b>{s.salesmen} salesmen</b> and <b>{s.supervisors} supervisor{s.supervisors === 1 ? "" : "s"}</b> to cover {num(s.tier_counts.A + s.tier_counts.B)} shops: {num(s.tier_counts.A)} big shops visited every week and {num(s.tier_counts.B)} visited every two weeks. Another {num(s.tier_counts.C)} small shops are served through wholesalers.</p>
          <p>Field cost: <b>{bdt(s.field_cost_month_bdt)} a month</b>, which is {pct(s.field_cost_pct_of_revenue)} of the targeted revenue ({bdt(s.revenue_month_bdt)}).</p>
          {data.territories.some((t) => t.workload_pct_of_month > 100) && <p className="text-sm text-amber-800">{data.territories.filter((t) => t.workload_pct_of_month > 100).length} salesman territories need more than a full month of work. Consider one more salesman there.</p>}
          <p>Use <b>Export to SFA</b> at the bottom to download every shop&apos;s target as CSV.</p>
        </>
      }
    >
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64"><ProductPicker /></div>
          <p className="pb-2 text-xs text-slate-500">{data.product && prodName
            ? <><b>{prodName}</b>: {num(data.product.shops)} shops should sell <b>{num(data.product.target_units_month)} units</b> ({bdt(data.product.target_value_month)}) a month. The shop table below shows each shop&apos;s target for this product only.</>
            : "Targets for all products together. Choose a product to see each shop's target for that product."}</p>
        </div>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Salesmen needed" value={<Num tag={tag} source="ceil((4·A + 2·B) / (26 × calls per day)) per zone"><Figure value={s.salesmen} unit="count" /></Num>} sub={`${s.supervisors} supervisors (1 per 9 salesmen)`} />
        <Stat label="Field cost per month" value={<Num tag="estimated" source="Salary + motorbike cost items"><Figure value={s.field_cost_month_bdt} unit="bdt" /></Num>} sub={<>{pct(s.field_cost_pct_of_revenue)} of revenue ({bdt(s.revenue_month_bdt)}) <TagBadge tag={tag} source={src} /></>} />
        <Stat label="Shops by size (tier)" value={<>A {num(s.tier_counts.A)} · B {num(s.tier_counts.B)} · C {num(s.tier_counts.C)}</>} sub="A key shops: weekly visit · B regular: every 2 weeks · C small: via a wholesaler" />
        <Stat label="Territory balance" value={`within ±${Math.round(Math.max(...Object.values(s.territory).map((z) => z.tolerance)) * 100)}%`} sub={Object.entries(s.territory).map(([z, v]) => `${z}: ${v.status}`).join(" · ")} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Territories" aside="Tap the map anywhere to place a new shop">
          <MapView onReady={onReady} className="h-[440px]" label="Map of shops by salesman territory" />
          <MapLegend title="Map key: colour is the salesman territory" items={[...data.territories.map((t) => ({ color: colours[t.territory_id], label: `Territory ${t.territory_id}` })), { color: mark.other, label: "Tier C shop, served through a wholesaler" }, { color: mark.factory, label: "Salesman base", shape: "ring" as const }]} />
          <p className="mt-1 text-xs text-slate-500">Travel times: {s.travel_times}. Big dots = salesman bases.</p>
        </Card>
        <Card title="Workload per salesman" aside="% of a 26-day month (visits + travel)">
          <ul className="space-y-3" data-testid="workload">
            {data.territories.map((t) => (
              <li key={t.territory_id} className="text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-medium" style={{ color: colours[t.territory_id] }}>{t.territory_id}</span>
                  <span className="inline-flex items-center gap-1.5">
                    {t.workload_pct_of_month > 100 && <StatusPill status="problem" label="Over 100%" />}
                    <Num tag={tag} source={src}>{pct(t.workload_pct_of_month, 0)}</Num>
                  </span>
                </div>
                <div className="truncate text-slate-600" title={t.name}>{t.name}</div>
                <Bar value={t.workload_pct_of_month} max={130} mark={[0, 100]} color={t.workload_pct_of_month > 100 ? "bg-problem-600" : "bg-teal-600"} label={`${t.territory_id}: ${pct(t.workload_pct_of_month, 0)} of a 26-day month`} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-600">Over 100% means the headcount formula, which ignores travel, under-counts here.</p>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Headcount per zone">
          <Table
            testId="headcount"
            head={["Zone", "Tier A", "Tier B", "Tier C", "FTE", "Salesmen", "Supervisors"]}
            rows={[...zonesHC, ...(div ? [div] : [])].map((h) => [
              h.level === "division" ? <b key="z">Division</b> : zn[h.unit_id] ?? h.unit_id,
              num(h.A), num(h.B), num(h.C), num(h.fte, 2),
              <Num key="s" tag={tag} source={src}>{num(h.salesmen)}</Num>,
              num(h.supervisors),
            ])}
          />
        </Card>
        <Card title="KPI targets per salesman" aside={s.kpi_source}>
          <Table
            testId="kpis"
            head={["Territory", "Target / month", "Productive calls", "Lines per call"]}
            rows={data.territories.map((t) => [
              t.territory_id,
              <Num key="v" tag={tag} source={src}>{bdt(t.target_value_month)}</Num>,
              <span key="p">{pct(t.productive_call_pct, 0)} → <b>{pct(t.productive_call_pct_target, 0)}</b></span>,
              <span key="l">{num(t.lines_per_call, 2)} → <b>{num(t.lines_per_call_target, 2)}</b></span>,
            ])}
          />
        </Card>
      </div>
      <Card title="Add a new shop" aside="Target from the 10 nearest similar shops × hotspot factor, ramped over 3 months">
        <div className="flex flex-wrap items-end gap-3">
          <div className="text-sm">{pin ? <>Point: {pin.lat}, {pin.lon}</> : <span className="text-slate-500">Tap the map to choose a point.</span>}</div>
          <div className="w-48"><Select label="Shop type" value={shopType} onChange={setShopType} options={[{ value: "", label: "Any type" }, ...types.map((t) => ({ value: t, label: t.replace("shpt_", "Type ") }))]} /></div>
          <Button
            testId="new-shop"
            disabled={!pin}
            onClick={async () => {
              setNsErr(null);
              try {
                setNs(await api<NewShopOut>("/engines/targets/new-shop", { method: "POST", json: { ...pin, shop_type: shopType || null } }));
              } catch (e) {
                setNs(null);
                setNsErr((e as Error).message);
              }
            }}
          >
            Estimate target
          </Button>
        </div>
        {nsErr && <div className="mt-3"><ErrorBox error={nsErr} /></div>}
        {ns && (
          <div className="mt-3">
            <p className="mb-2 text-xs text-slate-600">Based on {ns.neighbours.length} similar shops within {num(ns.neighbour_km_max, 1)} km.</p>
            <Table
              head={["Product", ...ns.ramp.map((r) => `Month ${r.month} (${Math.round(r.share * 100)}%)`), "Full month"]}
              rows={Object.entries(ns.full_month_units).sort((a, b) => b[1] - a[1]).map(([p, u]) => [pname[p] ?? `Product ${p}`, ...ns.ramp.map((r) => num(r.units[p] ?? 0, 1)), <Num key="f" tag="estimated" source="Peer shops × hotspot factor">{num(u, 1)} units</Num>])}
            />
          </div>
        )}
      </Card>
      <Card title="How to read the shop targets" aside="Every shop gets a tier and a territory">
        <div className="grid gap-3 md:grid-cols-3" data-testid="tier-help">
          {(data.tiers ?? []).map((t) => (
            <div key={t.tier} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-center gap-2"><span className={`rounded-md px-2 py-0.5 text-sm font-bold ${TIER_STYLE[t.tier]}`}>Tier {t.tier}</span><b className="text-sm">{t.name}</b><span className="ml-auto text-xs text-slate-500">{num(s.tier_counts[t.tier] ?? 0)} shops</span></div>
              <p className="mt-2 text-xs text-slate-700">{t.rule}</p>
              <p className="mt-1 text-xs font-medium text-slate-900">{t.action}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-600"><b>Territory</b> is the area one salesman covers. In <b>A-01</b>, the letter is the zone ({Object.entries(zn).sort().map(([z, n]) => `${z} = ${n.replace(/^Zone [A-Z] /, "")}`).join(", ")}) and the number is the salesman in that zone: A-01 is salesman 1 of zone A. &ldquo;Wholesaler&rdquo; means no salesman visits that shop. <b>Target</b> is what the shop should buy from you in a month; <b>suggested lines</b> are products most similar shops sell but this one does not yet.</p>
      </Card>
      <Card
        title={`Shop targets${prodName ? ` for ${prodName}` : ""} (${num(shops.length)} shops)`}
        aside={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select aria-label="Territory" className="min-h-11 w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-base text-slate-900 sm:min-h-10 sm:max-w-xs sm:text-sm" value={terr} onChange={(e) => { setTerr(e.target.value); setPage(1); }}>
              <option value="all">All territories</option>
              {data.territories.map((t) => <option key={t.territory_id} value={t.territory_id}>{t.territory_id} · {t.name}</option>)}
            </select>
            <Button kind="secondary" testId="export" onClick={() => download("/engines/targets/export.csv", "sfa_export.csv")}>Export to SFA (CSV)</Button>
          </div>
        }
      >
        <Table
          testId="shop-targets"
          head={["Shop", "Shop size (tier)", "Salesman territory", "Visits / month", "Target units / month", "Target value / month", "Suggested products to add"]}
          rows={rows.map((r) => [
            r.shop_id,
            <span key="t" title={tierOf[r.tier]?.rule} className={`whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${TIER_STYLE[r.tier] ?? ""}`}>{r.tier} · {tierOf[r.tier]?.name ?? ""}</span>,
            r.territory_id ? <span key="r" title={terrName[r.territory_id]} className="whitespace-nowrap"><b>{r.territory_id}</b><span className="block text-xs text-slate-600">Zone {r.territory_id.split("-")[0]} · salesman {Number(r.territory_id.split("-")[1])}</span></span> : <span key="r" className="text-slate-500">Wholesaler (no visit)</span>,
            r.visits_per_month ? `${r.visits_per_month} (${r.visits_per_month >= 4 ? "weekly" : "every 2 weeks"})` : "0",
            <Num key="u" tag={tag} source={src}>{num(r.target_units)}</Num>,
            <Num key="v" tag={tag} source={src}>{bdt(r.target_value)}</Num>,
            r.suggested_lines?.length ? <span key="s" className="text-xs">{r.suggested_lines.map((l) => `${l.sku} (${l.peer_carry_pct}% of peers)`).join(", ")}</span> : <span key="s" className="text-xs text-slate-400">none</span>,
          ])}
        />
        <div className="mt-2 flex items-center gap-2 text-xs">
          <Button kind="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {Math.max(1, Math.ceil(shops.length / PAGE))}</span>
          <Button kind="secondary" disabled={page * PAGE >= shops.length} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
        {s.allocation_status.floor + s.allocation_status.cap > 0 && (
          <Notice>In {s.allocation_status.floor} upazila × product groups the forecast was below 90% of recent sales, and in {s.allocation_status.cap} it was above 135%. Targets there sit at those limits.</Notice>
        )}
      </Card>
    </Page>
  );
}
