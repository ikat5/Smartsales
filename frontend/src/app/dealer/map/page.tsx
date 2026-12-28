"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { Btn } from "@/components/app/patterns";
import { Legend, MapView, esc, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { useSession } from "@/components/Shell";
import { TagBadge } from "@/components/Tag";
import { StatusPill } from "@/components/kit/status-pill";
import { Card, Empty, ErrorBox, Loading, Notice, Page, Select, Stat } from "@/components/ui";
import {
  filterRoutes,
  fitPoints,
  formatStopLabel,
  hasMissingRoads,
  orderedStops,
  toMapGeoJson,
  type DealerMapData,
} from "@/lib/dealerMap";
import { num } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { livePoints, type Live } from "@/lib/live";
import { mapChrome } from "@/lib/mapTheme";
import { markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

export default function DealerMapPage() {
  const { t } = useLang();
  const { me } = useSession();
  const { data, error, loading, reload } = useApi<DealerMapData>(me.dealer_id ? "/trade/dealer/map" : null);
  const live = useApi<Live>(me.dealer_id ? "/trade/dealer/live" : null), men = live.data?.salesmen, again = live.reload;
  const [marketId, setMarketId] = useState<number>(0);
  const [routeId, setRouteId] = useState<number>(0);
  const [map, setMap] = useState<MLMap | null>(null);
  const theme = useTheme(), chrome = useMemo(() => mapChrome(theme), [theme]);
  const themed = useRef(theme); // a theme switch recolours the layers but must not move the view

  const routesInMarket = useMemo(
    () => filterRoutes(data?.routes ?? [], marketId || null, null),
    [data?.routes, marketId],
  );
  const activeRouteId = routesInMarket.some((r) => r.id === routeId) ? routeId : 0;
  const visibleRoutes = useMemo(
    () => filterRoutes(data?.routes ?? [], marketId || null, activeRouteId || null),
    [data?.routes, marketId, activeRouteId],
  );
  const roadMissing = hasMissingRoads(visibleRoutes);

  useEffect(() => {
    if (!map || !data) return;
    const gj = toMapGeoJson(visibleRoutes, theme);
    setLayer(map, "dealer-supply", gj, [
      {
        id: "dealer-route-road",
        type: "line",
        filter: ["==", ["get", "kind"], "route"],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": ["get", "color"], "line-width": 3.5 },
      },
      {
        id: "dealer-shop-dot",
        type: "circle",
        filter: ["==", ["get", "kind"], "shop"],
        paint: {
          "circle-radius": 9,
          "circle-color": ["get", "color"],
          "circle-stroke-color": chrome.markerStroke,
          "circle-stroke-width": 2,
        },
      },
      {
        id: "dealer-shop-seq",
        type: "symbol",
        filter: ["==", ["get", "kind"], "shop"],
        layout: {
          "text-field": ["to-string", ["get", "seq"]],
          "text-size": 11,
          "text-font": ["Noto Sans Regular"],
          "text-allow-overlap": true,
        },
        paint: { "text-color": chrome.markerStroke },
      },
    ]);
    if (themed.current === theme) fitTo(map, fitPoints(visibleRoutes));
    themed.current = theme;
  }, [map, data, visibleRoutes, theme, chrome]);

  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && again(), 20_000);
    return () => clearInterval(id);
  }, [again]);
  useEffect(() => { // after the routes, so the salesmen are on top
    if (!map || !men || !data) return;
    const mark = markFor(theme);
    setLayer(map, "dealer-men", livePoints(men), [{ id: "dealer-men-c", type: "circle", paint: { "circle-radius": 14, "circle-color": ["case", ["==", ["get", "old"], 1], mark.other, mark.live], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 3 } }, nameLayer("dealer-men-t", 1.3)]);
  }, [map, men, data, visibleRoutes, theme, chrome]);

  const onReady = useCallback((m: MLMap) => {
    setMap(m);
    m.on("click", (e: MapMouseEvent) => {
      const layer = m.getLayer("dealer-shop-dot") ? ["dealer-shop-dot"] : [];
      if (!layer.length) return;
      const f = m.queryRenderedFeatures(e.point, { layers: layer })[0];
      if (!f) return;
      const p = f.properties as Record<string, unknown>;
      const owner = p.ownerName ? `<br/>${esc(p.ownerName)}` : "";
      const phone = p.phone ? `<br/>${esc(p.phone)}` : "";
      const html = `<b>${esc(p.label)}</b><br/>${esc(p.routeName)} · ${esc(p.marketName)}${owner}${phone}`;
      import("maplibre-gl").then(({ Popup }) => new Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML(html).addTo(m));
    });
  }, []);

  if (!me.dealer_id) {
    return (
      <Page title={t("map")} icon="route">
        <ErrorBox error={t("dealerNotLinked")} />
      </Page>
    );
  }

  return (
    <Page title={t("map")} intro={t("mapIntro")} icon="route" ready={!!data || !!error}>
      {error && <ErrorBox error={error} onRetry={reload} />}
      <div className="mb-4"><Btn kind="soft" icon="team" href="/dealer/live">{t("seeLive")}</Btn></div>
      {!data && !error && loading && <Loading what={t("loading")} />}
      {data && data.markets.length === 0 && <Empty title={t("mapEmpty")}>{t("mapEmptyText")}</Empty>}
      {data && data.markets.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="dealer-map-summary">
            <Stat label={t("mapMarketsCount")} value={num(data.summary.markets)} />
            <Stat label={t("mapRoutesCount")} value={num(data.summary.routes)} />
            <Stat label={t("mapShopsCount")} value={num(data.summary.shops)} />
            <Stat
              label={t("mapDistanceLabel")}
              value={t("mapDistanceKm", { km: num(data.summary.total_distance_km, 2) })}
              sub={data.dealer.source_tag ? <TagBadge tag={data.dealer.source_tag} /> : undefined}
            />
          </div>

          {data.routes.length === 0 ? (
            <Empty title={t("mapNoRoutes")}>{t("mapNoRoutesText")}</Empty>
          ) : (
            <>
              <Card>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label={t("mapMarketLabel")}
                    value={marketId}
                    onChange={(v) => {
                      setMarketId(v);
                      setRouteId(0);
                    }}
                    options={[
                      { value: 0, label: t("mapAllMarkets") },
                      ...data.markets.map((m) => ({ value: m.id, label: m.name })),
                    ]}
                    testId="dealer-map-market-filter"
                  />
                  <Select
                    label={t("mapRouteLabel")}
                    value={activeRouteId}
                    onChange={setRouteId}
                    options={[
                      { value: 0, label: t("mapAllRoutes") },
                      ...routesInMarket.map((r) => ({ value: r.id, label: `${r.name} (${r.stops.length})` })),
                    ]}
                    testId="dealer-map-route-filter"
                  />
                </div>
              </Card>

              {roadMissing && (
                <div data-testid="dealer-map-no-road">
                  <Notice kind="warn">{t("mapNoRoadNotice")}</Notice>
                </div>
              )}

              <Card title={t("mapLegend")} aside={data.dealer.name ?? undefined}>
                <MapView onReady={onReady} className="h-[320px] sm:h-[440px]" />
                <div data-testid="dealer-map-legend" aria-label={t("mapLegend")}>
                  <Legend
                    items={visibleRoutes.map((r) => ({
                      color: r.color,
                      label: `${r.name} · ${r.market_name} (${r.stops.length})${r.line_kind !== "none" ? ` · ${t("mapRoadBadge")}` : ""}`,
                    }))}
                  />
                </div>
              </Card>

              <div className="space-y-4" data-testid="dealer-map-route-list">
                {visibleRoutes.map((r) => {
                  const stops = orderedStops(r);
                  return (
                    <Card
                      key={r.id}
                      title={
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <span className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
                          <span>{r.name}</span>
                          <span className="text-base font-normal text-ink-2">· {r.market_name}</span>
                        </span>
                      }
                      aside={
                        <span className="inline-flex flex-wrap items-center gap-2 tabular-nums">
                          {r.line_kind !== "none" && <span>{t("mapDistanceKm", { km: num(r.distance_km, 2) })}</span>}
                          {r.line_kind !== "none" && (
                            <StatusPill
                              status="good"
                              label={t("mapRoadBadge")}
                              testId={`route-badge-${r.id}`}
                            />
                          )}
                        </span>
                      }
                    >
                      {stops.length === 0 ? (
                        <p className="text-base text-ink-2">{t("mapNoStops")}</p>
                      ) : (
                        <ol aria-label={`${r.name} ${t("mapStopOrder")}`} className="grid gap-2 text-base sm:grid-cols-2">
                          {stops.map((s) => (
                            <li
                              key={s.shop_id}
                              className="flex items-start gap-2 rounded-lg border border-hairline bg-subtle px-3 py-2"
                            >
                              <span
                                className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                                style={{ backgroundColor: r.color }}
                              >
                                {s.seq}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-medium text-ink">{formatStopLabel(s)}</div>
                                {(s.owner_name || s.phone) && (
                                  <div className="truncate text-base text-ink-2">
                                    {[s.owner_name, s.phone].filter(Boolean).join(" · ")}
                                  </div>
                                )}
                              </div>
                            </li>
                          ))}
                        </ol>
                      )}
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </Page>
  );
}
