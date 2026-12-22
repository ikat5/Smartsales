"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { MapLegend } from "@/components/kit/map-legend";
import { StatusPill } from "@/components/kit/status-pill";
import { MapView, arrowLayer, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { Button, Card, ErrorBox, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { herePoint, nextShop, routeLine, startPoint, routeShops, visitedLine, type RouteMap } from "@/lib/routeMap";
import { fc, markFor } from "@/lib/supply";
import { fencePoints, pathLine } from "@/lib/tracking";
import { mapChrome } from "@/lib/mapTheme";
import { useTheme } from "@/lib/theme";

/** Today's shops with names, the planned line and the visited shops in order. In click mode a tap moves the SR there. */
export function SrRouteMap({ d, reload, onMoved }: { d: RouteMap; reload: () => void; onMoved: () => void }) {
  const { t, lang } = useLang();
  const [map, setMap] = useState<MLMap | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const next = nextShop(d.shops);
  const theme = useTheme(), mark = markFor(theme), chrome = useMemo(() => mapChrome(theme), [theme]);
  const walked = theme === "dark" ? mark.live : "#1d4ed8"; // the walked path needs its own blue in light, a lighter one on navy

  async function send(path: "step" | "reset", json: object) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await api(`/field/sr/demo/${path}`, { method: "POST", json });
      reload();
      onMoved();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const click = useRef<(e: MapMouseEvent) => void>(() => {});
  click.current = (e) => {
    if (!d.demo || !map) return;
    const hit = map.queryRenderedFeatures(e.point, { layers: ["sr-shops-c"] })[0];
    void send("step", hit ? { shop_id: Number(hit.properties.id) } : { lon: e.lngLat.lng, lat: e.lngLat.lat });
  };

  useEffect(() => {
    if (!map) return;
    setLayer(map, "sr-fence", fc(d.market?.fence ? [{ type: "Feature", geometry: d.market.fence, properties: {} }] : []), [{ id: "sr-fence-l", type: "line", paint: { "line-color": mark.depot, "line-width": 1.5, "line-dasharray": [3, 2] } }]);
    setLayer(map, "sr-plan", routeLine(d), [{ id: "sr-plan-l", type: "line", paint: { "line-color": mark.chain, "line-width": 2.5, "line-dasharray": [2, 1.5] } }]);
    setLayer(map, "sr-path", visitedLine(d), [{ id: "sr-path-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": mark.visited, "line-width": 4 } }, arrowLayer("sr-path-a", mark.visited)]);
    setLayer(map, "sr-walk", pathLine(d.path), [{ id: "sr-walk-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": walked, "line-width": 4 } }, arrowLayer("sr-walk-a", walked)]);
    setLayer(map, "sr-start", startPoint(d.market), [{ id: "sr-start-c", type: "circle", paint: { "circle-radius": 9, "circle-color": mark.depot, "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } }, nameLayer("sr-start-t", 1.3)]);
    setLayer(map, "sr-here", herePoint(d.path), [{ id: "sr-here-c", type: "circle", paint: { "circle-radius": 17, "circle-color": walked, "circle-opacity": 0.35, "circle-stroke-color": walked, "circle-stroke-width": 2 } }]);
    setLayer(map, "sr-shops", routeShops(d.shops), [
      { id: "sr-shops-c", type: "circle", paint: { "circle-radius": 11, "circle-color": ["case", ["==", ["get", "v"], 1], mark.visited, mark.pending], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } },
      { id: "sr-shops-n", type: "symbol", layout: { "text-field": ["get", "n"], "text-size": 11, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true }, paint: { "text-color": chrome.markerStroke } },
      nameLayer("sr-shops-t", 1.3),
    ]);
  }, [map, d, mark, chrome, walked]);
  const fitted = useRef(false);
  useEffect(() => {
    if (!map || fitted.current) return;
    fitted.current = true;
    fitTo(map, [...d.shops.map((s) => [s.lon, s.lat] as [number, number]), ...startPoint(d.market).features.map((f) => (f.geometry as GeoJSON.Point).coordinates as [number, number]), ...fencePoints(d.market?.fence), ...d.path.map((p) => [p.lon, p.lat] as [number, number])], 40, 16); // one salesman on foot: street level
  }, [map, d]);

  if (!d.market) return null;
  return (
    <Card title={t("myRoute")}>
      {d.demo && <Notice>{t("demoHelp")}</Notice>}
      {problem && <div className="mt-3"><ErrorBox error={problem} /></div>}
      <div className="mt-3">
        <MapView onReady={(m) => { setMap(m); m.on("click", (e) => click.current(e)); }} className={`h-[380px] ${d.demo ? "[&_canvas]:!cursor-pointer" : ""}`} label={t("myRoute")} />
        <MapLegend title={t("mapKey")} items={[{ color: mark.visited, label: t("keyVisited") }, { color: mark.pending, label: t("keyPending") }, { color: mark.visited, label: t("keyDone") }, { color: walked, label: t("keyHere") }, { color: walked, label: t("keyWalked") }, { color: mark.depot, label: t("keyStart") }, { color: mark.chain, label: t("keyPlan"), dashed: true }, ...(d.market?.fence ? [{ color: mark.depot, label: t("keyFence"), dashed: true }] : [])]} />
      </div>
      {d.demo && (
        <div className="mt-3 flex flex-wrap gap-2">
          {next && <Button loading={busy} testId="demo-next" onClick={() => send("step", { shop_id: next.id })}>{t("demoNext", { shop: next.name })}</Button>}
          <Button kind="secondary" disabled={busy || !d.path.length} testId="demo-reset" onClick={() => send("reset", {})}>{t("demoReset")}</Button>
        </div>
      )}
      <ol className="mt-3 divide-y divide-hairline" data-testid="route-shops">
        {d.shops.map((s, i) => {
          const label = <><span className="font-medium text-ink">{digits(String(i + 1), lang)}. {s.name}</span>{s.area && <span className="text-sm text-ink-2"> {s.area}</span>}</>;
          return (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
              {d.demo ? <button type="button" disabled={busy} className="min-h-11 flex-1 text-left hover:underline" onClick={() => send("step", { shop_id: s.id })}>{label}</button> : <span className="min-h-11 flex-1 py-2">{label}</span>}
              {s.visited && <StatusPill status="good" label={t("keyVisited")} />}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
