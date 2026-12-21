"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { MapLegend } from "@/components/kit/map-legend";
import { MapView, arrowLayer, fitTo, popupCards, setFactories, setLayer, setPoints } from "@/components/MapView";
import { TagBadge } from "@/components/Tag";
import { Card, ErrorBox, Notice, Select, Table } from "@/components/ui";
import { num } from "@/lib/format";
import { markFor, areaOptions, chainFeatures, chainLine, dealerCard, dealerFeatures, depotCard, depotFeatures, dist, fc, inArea, lineFeature, shopCard, shopFeatures, type Net } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

/** The real supply chain from the company's own records: factory, dealer, shop, as one line in one colour. */
export function SupplyChainMap() {
  const { data, error, reload } = useApi<Net>("/trade/supply-map?paths=true");
  const net = data?.shops ? data : undefined;
  const theme = useTheme(), mark = markFor(theme);
  const themed = useRef(theme); // a theme switch recolours the layers but must not move the view
  const [map, setMap] = useState<MLMap | null>(null);
  const [dealer, setDealer] = useState(0);
  const [district, setDistrict] = useState("");
  const [upazila, setUpazila] = useState("");
  const [shop, setShop] = useState(0);

  const view = useMemo(() => {
    if (!net) return null;
    const shops = net.shops.filter((s) => inArea(s, district, upazila) && (!dealer || s.dealer_id === dealer));
    const on = new Set(shops.map((s) => s.dealer_id)); // a dealer outside the chosen area still shows when it supplies a shop inside
    return { shops, dealers: net.dealers.filter((d) => (dealer ? d.id === dealer : on.has(d.id) || inArea(d, district, upazila))) };
  }, [net, dealer, district, upazila]);

  useEffect(() => {
    if (!map || !net || !view) return;
    setLayer(map, "chain", chainFeatures(net, view.dealers, view.shops), [
      { id: "chain-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": mark.chain, "line-width": 2.5 } }, arrowLayer("chain-a", mark.chain),
    ]);
    setPoints(map, "c-shops", shopFeatures(view.shops), mark.shop, { r: 6, namesFrom: 11.5 });
    setPoints(map, "c-dealers", dealerFeatures(view.dealers), mark.dealer, { r: 9, namesFrom: 8.5 });
    setFactories(map, "c-factory", depotFeatures({ ...net, depots: [] }));
    const pts = [...view.shops.map((s) => [s.lon, s.lat]), ...view.dealers.flatMap((d) => (d.lon == null ? [] : [[d.lon, d.lat]]))] as [number, number][];
    if (!dealer && !district && view.dealers.length) pts.push([net.factory.lon, net.factory.lat]);
    if (themed.current === theme) fitTo(map, pts);
    themed.current = theme;
  }, [map, net, view, dealer, district, theme, mark]);

  const pick = net?.shops.find((s) => s.id === shop), pickDealer = net?.dealers.find((d) => d.id === pick?.dealer_id);
  useEffect(() => {
    if (!map || !net) return;
    const line = pick && pickDealer ? chainLine(net, pickDealer, pick) : [];
    setLayer(map, "one", fc(line.length ? [lineFeature(line)] : []), [{ id: "one-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": mark.chain, "line-width": 7, "line-opacity": 0.55 } }]);
    if (line.length) fitTo(map, pickDealer?.lon == null ? line : [[pickDealer.lon, pickDealer.lat!], [pick!.lon, pick!.lat]], 60);
  }, [map, net, pick, pickDealer, theme, mark]);

  const cards = useRef<Parameters<typeof popupCards>[1]>(() => ({}));
  cards.current = () => ({
    "c-dealers-c": (p) => { const d = net?.dealers.find((x) => x.id === p.id); return d && net ? dealerCard(d, net, theme) : null; },
    "c-factory-c": () => (net ? depotCard(net.factory, theme) : null),
    "c-shops-c": (p) => { const s = net?.shops.find((x) => x.id === p.id); return s && net ? shopCard(s, net, theme) : null; },
  });
  const onReady = useCallback((m: MLMap) => { setMap(m); popupCards(m, () => cards.current()); }, []);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const linked = view?.shops.filter((s) => s.dealer_id != null) ?? [];
  const roads = linked.some((s) => s.dealer_leg?.kind === "road");
  const { districts, upazilas } = areaOptions(net?.shops ?? [], district);
  const tag = net?.dealers.some((d) => d.source_tag === "simulated") ? "simulated" : net?.dealers.length ? "real" : null;
  return (
    <Card title="Supply chain: factory, dealer, shop" aside={<>Who really supplies whom, from your dealers, markets and routes{tag && <TagBadge tag={tag} source="Dealers, markets and route shops of your company" />}</>}>
      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select label="Dealer" value={dealer} onChange={(v) => { setDealer(v); setShop(0); }} options={[{ value: 0, label: "All dealers" }, ...(net?.dealers ?? []).map((d) => ({ value: d.id, label: d.name }))]} testId="chain-dealer" />
        <Select label="District" value={district} onChange={(v) => { setDistrict(v); setUpazila(""); setShop(0); }} options={districts} testId="chain-district" />
        <Select label="Upazila" value={upazila} onChange={(v) => { setUpazila(v); setShop(0); }} options={upazilas} testId="chain-upazila" />
        <Select label="Show the way to one shop" value={shop} onChange={setShop} options={[{ value: 0, label: "None" }, ...linked.map((s) => ({ value: s.id, label: s.name }))]} testId="chain-shop" />
      </div>
      <MapView onReady={onReady} className="h-[480px]" label="Map of the factory, dealers and the shops they supply" />
      <MapLegend title="Map key" items={[{ color: mark.chain, label: "Way of the goods: factory, dealer, shop (arrows show the direction)", shape: "line" }, { color: mark.factory, label: "Factory", shape: "factory" }, { color: mark.dealer, label: "Dealer" }, { color: mark.shop, label: "Shop" }]} />
      <p className="mt-1 text-xs text-slate-500">A dot with a number is a group: click it to zoom in. Point at or tap a dealer or shop for its card. {roads ? "Lines follow roads where a road line is stored; the other lines are straight." : "Lines are straight until the analysis runs again and stores the roads."} A dealer without shops has no line. Dealers stand at the centre of the area in their address.</p>
      {net && !net.dealers.length && <div className="mt-3"><Notice>No dealer is recorded yet, so there is no chain to draw. <Link className="underline" href="/company/trade/dealers">Add your dealers</Link>, then give each market a dealer and each route its shops.</Notice></div>}
      {!!net?.dealers.length && !linked.length && <div className="mt-3"><Notice>No shop here is linked to a dealer. A shop gets its dealer from its route&apos;s market: <Link className="underline" href="/company/field">open Field, Markets</Link>.</Notice></div>}
      {pick && pickDealer && <p className="mt-3 text-sm text-slate-800" data-testid="chain-one"><b>{net!.factory.name}</b> → <b>{pickDealer.name}</b> ({dist(pickDealer.factory_leg?.km, pickDealer.factory_leg?.kind)}) → <b>{pick.name}</b> ({dist(pick.dealer_leg?.km, pick.dealer_leg?.kind)})</p>}
      {!!view?.dealers.length && (
        <div className="mt-4"><Table testId="chain-dealers" head={["Dealer", "Address", "Upazila", "Shops served", "From the factory"]} align={["left", "left", "left", "right", "right"]}
          rows={[...view.dealers].sort((a, b) => b.shops - a.shops).map((d) => [<b key="n">{d.name}</b>, d.address ?? d.area ?? "not stored", d.upazila ?? "–", num(d.shops), d.factory_leg ? dist(d.factory_leg.km, d.factory_leg.kind) : "not on the map"])} /></div>
      )}
    </Card>
  );
}
