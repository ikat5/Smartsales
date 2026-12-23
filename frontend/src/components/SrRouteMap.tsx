"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { MapLegend } from "@/components/kit/map-legend";
import { StatusPill } from "@/components/kit/status-pill";
import { MapView, arrowLayer, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { Button, Card, ErrorBox, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { herePoint, nextShop, routeLine, startPoint, routeShops, visitedLine, type RouteMap } from "@/lib/routeMap";
import { betterWay, distanceText, inView, needWay, roadLine, target, type Way } from "@/lib/wayTo";
import { fc, lineFeature, markFor } from "@/lib/supply";
import { fencePoints, pathLine } from "@/lib/tracking";
import { mapChrome } from "@/lib/mapTheme";
import { useTheme } from "@/lib/theme";
import { useLivePosition } from "@/lib/useLocation";

/** Where the SR is now, the road way to the market or the next shop, today's shops and the way walked. In click mode a tap moves the SR there. */
export function SrRouteMap({ d, working, reload, onMoved }: { d: RouteMap; working: boolean; reload: () => void; onMoved: () => void }) {
  const { t, lang } = useLang();
  const [map, setMap] = useState<MLMap | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const next = nextShop(d.shops);
  const [chosen, setChosen] = useState<number | null>(null);
  const live = useLivePosition();
  const tapped = d.demo ? d.path.at(-1) : undefined; // in click mode the last tap is where the SR stands
  const [lon, lat] = tapped ? [tapped.lon, tapped.lat] : live ? [live.lon, live.lat] : [null, null];
  const me = useMemo(() => (lon == null || lat == null ? null : { lon, lat }), [lon, lat]);
  const goal = target(d, working, chosen), key = goal?.key;
  const [way, setWay] = useState<Way | null>(null);
  const asked = useRef<{ key: string; lon: number; lat: number; at: number; road: boolean } | null>(null);
  const shown = way && way.key === key ? way : null; // never the way to another place
  const [follow, setFollow] = useState<"all" | "me" | null>("all"); // null: the SR moved the map by hand
  const theme = useTheme(), mark = markFor(theme), chrome = useMemo(() => mapChrome(theme), [theme]);
  const walked = theme === "dark" ? mark.live : "#1d4ed8"; // the walked path needs its own blue in light, a lighter one on navy
  const wayColor = mark.dealer;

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
  const ask = useCallback(async () => {
    if (!me || !key || document.visibilityState !== "visible" || !needWay(asked.current, { ...me, key }, Date.now())) return;
    const mine = { ...me, key, at: Date.now(), road: false };
    asked.current = mine;
    try {
      const r = await api<Omit<Way, "key">>("/field/sr/directions", { method: "POST", json: { ...me, shop_id: key === "start" ? null : Number(key) } });
      mine.road = r.kind === "road";
      if (asked.current === mine) setWay((old) => betterWay(old, { ...r, key }));
    } catch { /* the dot stays right without the line; needWay tries again after 20 s */ }
  }, [me, key]);
  useEffect(() => {
    void ask();
    const id = setInterval(ask, 5_000); // needWay decides; this also retries while the SR stands still
    return () => clearInterval(id);
  }, [ask]);

  const click = useRef<(e: MapMouseEvent) => void>(() => {});
  click.current = (e) => {
    if (!map) return;
    const hit = map.queryRenderedFeatures(e.point, { layers: ["sr-shops-c"] })[0];
    if (!d.demo) return void (hit && choose(Number(hit.properties.id)));
    void send("step", hit ? { shop_id: Number(hit.properties.id) } : { lon: e.lngLat.lng, lat: e.lngLat.lat });
  };

  useEffect(() => {
    if (!map) return;
    setLayer(map, "sr-fence", fc(d.market?.fence ? [{ type: "Feature", geometry: d.market.fence, properties: {} }] : []), [{ id: "sr-fence-l", type: "line", paint: { "line-color": mark.depot, "line-width": 1.5, "line-dasharray": [3, 2] } }]);
    setLayer(map, "sr-plan", routeLine(d), [{ id: "sr-plan-l", type: "line", paint: { "line-color": mark.chain, "line-width": 2.5, "line-dasharray": [2, 1.5] } }]);
    setLayer(map, "sr-path", visitedLine(d), [{ id: "sr-path-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": mark.visited, "line-width": 4 } }, arrowLayer("sr-path-a", mark.visited)]);
    setLayer(map, "sr-walk", pathLine(d.path), [{ id: "sr-walk-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": walked, "line-width": 4 } }, arrowLayer("sr-walk-a", walked)]);
    setLayer(map, "sr-start", startPoint(d.market), [{ id: "sr-start-c", type: "circle", paint: { "circle-radius": 9, "circle-color": mark.depot, "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } }, nameLayer("sr-start-t", 1.3)]);
    setLayer(map, "sr-shops", routeShops(d.shops), [
      { id: "sr-shops-c", type: "circle", paint: { "circle-radius": 11, "circle-color": ["case", ["==", ["get", "v"], 1], mark.visited, mark.pending], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } },
      { id: "sr-shops-n", type: "symbol", layout: { "text-field": ["get", "n"], "text-size": 11, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true }, paint: { "text-color": chrome.markerStroke } },
      nameLayer("sr-shops-t", 1.3),
    ]);
  }, [map, d, mark, chrome, walked]);
  useEffect(() => { // after the layers above, so the dot is on top and the way is under the shops
    if (!map) return;
    setLayer(map, "sr-way", fc(roadLine(shown).length ? [lineFeature(roadLine(shown))] : []), [{ id: "sr-way-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": wayColor, "line-width": 6, "line-opacity": 0.85 } }]);
    map.moveLayer("sr-way-l", "sr-path-l");
    setLayer(map, "sr-here", me ? herePoint([{ ts: "", ...me }]) : herePoint(d.path), [
      { id: "sr-here-r", type: "circle", paint: { "circle-radius": 20, "circle-color": walked, "circle-opacity": 0.25 } },
      { id: "sr-here-c", type: "circle", paint: { "circle-radius": 8, "circle-color": walked, "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 3 } },
    ]);
  }, [map, d, me, shown, chrome, walked, wayColor]);

  const goalLon = goal?.lon, goalLat = goal?.lat, fittedTo = useRef("");
  useEffect(() => { // the camera, as in a ride app: the whole way until the SR moves the map or asks for their own place
    if (!map || !me || !follow) return;
    if (follow === "me") return void map.easeTo({ center: [me.lon, me.lat], zoom: Math.max(map.getZoom(), 16) });
    const view = map.getBounds(), now = `${key} ${!!shown}`;
    if (fittedTo.current === now && inView(me, [view.getWest(), view.getSouth(), view.getEast(), view.getNorth()])) return;
    fittedTo.current = now;
    fitTo(map, [[me.lon, me.lat], ...(goalLon == null || goalLat == null ? [] : [[goalLon, goalLat] as [number, number]]), ...((shown?.path ?? []) as [number, number][])], 70, 16); // 70: clear of the zoom buttons
  }, [map, me, follow, key, shown, goalLon, goalLat]);
  const fitted = useRef(false);
  useEffect(() => { // until the phone has found its position: the market
    if (!map || fitted.current || fittedTo.current) return;
    fitted.current = true;
    fitTo(map, [...d.shops.map((s) => [s.lon, s.lat] as [number, number]), ...startPoint(d.market).features.map((f) => (f.geometry as GeoJSON.Point).coordinates as [number, number]), ...fencePoints(d.market?.fence), ...d.path.map((p) => [p.lon, p.lat] as [number, number])], 40, 16); // one salesman on foot: street level
  }, [map, d]);

  const choose = (id: number) => { setChosen(id); setFollow("all"); };
  const placeName = goal && (goal.key === "start" ? d.market?.name : goal.name);

  if (!d.market) return null;
  return (
    <Card title={t("myRoute")}>
      {d.demo && <Notice>{t("demoHelp")}</Notice>}
      {problem && <div className="mt-3"><ErrorBox error={problem} /></div>}
      {goal && placeName && (
        <div className="mt-3" data-testid="way">
          <p className="font-semibold text-ink">{t("wayTo", { place: placeName })}</p>
          {shown ? (
            <p className="text-ink-2"><strong className="font-display text-xl text-ink" data-testid="way-km">{distanceText(shown.km, t, lang)}</strong> · {shown.minutes == null ? t("wayStraight") : digits(t("wayMin", { min: String(shown.minutes) }), lang)}</p>
          ) : <p className="text-ink-2">{me ? `${t("loading")}…` : t("wayFinding")}</p>}
          {!tapped && live && live.accuracy > 100 && <p className="text-ink-2">{digits(t("wayRough", { m: String(Math.round(live.accuracy)) }), lang)}</p>}
        </div>
      )}
      <div className="mt-3">
        <MapView onReady={(m) => { setMap(m); m.on("click", (e) => click.current(e)); m.on("movestart", (e) => { if ((e as { originalEvent?: Event }).originalEvent) setFollow(null); }); }} className={`h-[60dvh] min-h-[380px] ${d.demo ? "[&_canvas]:!cursor-pointer" : ""}`} label={t("myRoute")} />
        {me && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button kind="secondary" testId="way-me" onClick={() => setFollow("me")}>{t("wayMe")}</Button>
            {goal && <Button kind="secondary" testId="way-all" onClick={() => { fittedTo.current = ""; setFollow("all"); }}>{t("wayAll")}</Button>}
          </div>
        )}
        <MapLegend title={t("mapKey")} items={[{ color: mark.visited, label: t("keyVisited") }, { color: mark.pending, label: t("keyPending") }, { color: mark.visited, label: t("keyDone") }, { color: walked, label: t("keyHere") }, { color: wayColor, label: t("keyWay") }, { color: walked, label: t("keyWalked") }, { color: mark.depot, label: t("keyStart") }, { color: mark.chain, label: t("keyPlan"), dashed: true }, ...(d.market?.fence ? [{ color: mark.depot, label: t("keyFence"), dashed: true }] : [])]} />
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
              {d.demo ? <button type="button" disabled={busy} className="min-h-11 flex-1 text-left hover:underline" onClick={() => send("step", { shop_id: s.id })}>{label}</button> : <button type="button" aria-pressed={goal?.key === String(s.id)} className="min-h-12 flex-1 text-left hover:underline aria-pressed:font-semibold" onClick={() => choose(s.id)}>{label}</button>}
              {s.visited && <StatusPill status="good" label={t("keyVisited")} />}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
