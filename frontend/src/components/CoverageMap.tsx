"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { MapLegend } from "@/components/kit/map-legend";
import { MapView, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { Card, ErrorBox, LinkButton, Loading, Stat, Table } from "@/components/ui";
import { paletteFor } from "@/lib/palette";
import { useTheme } from "@/lib/theme";
import { coverShops, coverStats, marketAreas, marketColours, type Coverage } from "@/lib/coverage";
import { markFor } from "@/lib/supply";
import { useApi } from "@/lib/useApi";

/** All markets at once: whose area each one is today, and the shops no route covers. */
export function CoverageMap() {
  const theme = useTheme(), mark = markFor(theme);
  const { data: c, error, reload } = useApi<Coverage>("/field/coverage");
  const [map, setMap] = useState<MLMap | null>(null);
  const fitted = useRef(false);
  useEffect(() => {
    if (!map || !c?.markets?.length) return;
    setLayer(map, "cover-areas", marketAreas(c.markets, theme), [
      { id: "cover-areas-f", type: "fill", paint: { "fill-color": ["get", "c"], "fill-opacity": 0.18 } },
      { id: "cover-areas-l", type: "line", paint: { "line-color": ["get", "c"], "line-width": 2 } },
      { id: "cover-areas-t", type: "symbol", layout: { "text-field": ["get", "name"], "text-size": 12, "text-font": ["Noto Sans Regular"] }, paint: { "text-color": "#111827", "text-halo-color": "#fff", "text-halo-width": 1.5 } },
    ]);
    setLayer(map, "cover-shops", coverShops(c, theme), [{ id: "cover-shops-c", type: "circle", paint: { "circle-radius": 4.5, "circle-color": ["get", "c"], "circle-stroke-color": "#fff", "circle-stroke-width": 1 } }, { ...nameLayer("cover-shops-t"), minzoom: 13 }]);
    if (!fitted.current) {
      fitted.current = true;
      fitTo(map, c.shops.map((s) => [s.lon, s.lat]));
    }
  }, [map, c, theme]);

  if (error) return <ErrorBox error={`Could not load the area map. ${error}`} onRetry={reload} />;
  if (!c) return <Loading what="Area map" />;
  if (!c.markets?.length) return null;
  const s = coverStats(c), col = marketColours(c.markets, theme);
  return (
    <Card title="Area covered by all salesmen today" className="mb-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Shops on a salesman's route" value={`${s.onRoute} of ${s.shops}`} sub={s.noRoute ? `${s.noRoute} shops on no route` : "every shop is covered"} />
        <Stat label="Markets with a salesman today" value={`${s.staffed} of ${s.markets}`} />
        <Stat label="Shops visited today" value={String(s.visited)} />
      </div>
      <div className="mt-3">
        <MapView onReady={setMap} className="h-[460px]" label="Area covered by all salesmen" />
        <MapLegend items={[{ color: paletteFor(theme)[0], label: "Market area (one colour each), with today's salesman" }, { color: mark.visited, label: "Shop visited today" }, { color: mark.other, label: "Shop on no route" }]} />
        <div className="mt-3"><LinkButton href="/company/field/live">Open the live map: where each salesman is now</LinkButton></div>
      </div>
      <div className="mt-3">
        <Table head={["Market", "Salesman today", "Shops", "Visited today"]} rows={c.markets.map((m) => [
          <span key="m" className="inline-flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-sm" style={{ background: col.get(m.id) }} />{m.name}</span>,
          m.salesmen ?? <span key="n" className="text-rose-700">No salesman</span>, String(m.shops), `${m.visited} of ${m.shops}`])} />
      </div>
    </Card>
  );
}
