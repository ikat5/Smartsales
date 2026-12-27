"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { MapLegend } from "@/components/kit/map-legend";
import { drawDay, hereAt, hereLayers, walkedColor } from "@/components/dayLayers";
import { MapView, fitTo, setLayer } from "@/components/MapView";
import { Button, ErrorBox, Notice } from "@/components/ui";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { Glyph } from "@/components/app/Glyph";
import { StopDot } from "@/components/app/patterns";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { minutesSince } from "@/lib/live";
import { course, glide, rest, type Course } from "@/lib/moving";
import { nextShop, progress, startPoint, type RouteMap } from "@/lib/routeMap";
import { betterWay, distanceText, inView, metres, needWay, roadLine, target, type Way } from "@/lib/wayTo";
import { fc, lineFeature, markFor } from "@/lib/supply";
import { fencePoints } from "@/lib/tracking";
import { mapChrome } from "@/lib/mapTheme";
import { useTheme } from "@/lib/theme";
import { useLivePosition } from "@/lib/useLocation";

const OFF_M = 50; // farther from the road than this: ask for a new way

/** `shop` is the shop the way goes to; null on the way to the market. `way` says how far it is. */
export type Goal = { name: string; shop: RouteMap["shops"][number] | null; way: React.ReactNode };

/** The map fills the top of the page: where the SR is now, the road way to the market or the next shop, today's shops and the way walked. `top` floats on it,
 * `sheet` lies below it. Everything else about the map is behind one button. In click mode a tap moves the SR there. */
export function SrRouteMap({ d, working, reload, onMoved, top, sheet }: { d: RouteMap; working: boolean; reload: () => void; onMoved: () => void; top: React.ReactNode; sheet: (goal: Goal | null) => React.ReactNode }) {
  const { t, lang } = useLang();
  const [map, setMap] = useState<MLMap | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const next = nextShop(d.shops);
  const [chosen, setChosen] = useState<number | null>(null);
  const live = useLivePosition();
  const tapped = d.demo ? d.path.at(-1) : undefined; // in click mode the last tap is where the SR stands
  const [lon, lat] = tapped ? [tapped.lon, tapped.lat] : live ? [live.lon, live.lat] : [null, null];
  const me = useMemo(() => (lon == null || lat == null ? null : { lon, lat }), [lon, lat]);
  const track = useRef<Course | null>(null);
  if (me) track.current = course(track.current, tapped ? { ...me, accuracy: 0 } : { ...live!, ...me });
  const deg = track.current?.deg ?? null;
  const goal = target(d, working, chosen), key = goal?.key;
  const [way, setWay] = useState<Way | null>(null);
  const asked = useRef<{ key: string; lon: number; lat: number; at: number; road: boolean } | null>(null);
  const shown = way && way.key === key ? way : null; // never the way to another place
  const ahead = useMemo(() => (me && shown?.kind === "road" ? rest(shown.path, me) : null), [me, shown]);
  const offRoad = useRef<number | null>(null);
  offRoad.current = ahead?.off ?? null;
  const [headUp, setHeadUp] = useState(false); // the map turns with the salesman
  const [follow, setFollow] = useState<"all" | "me" | null>("all"); // null: the SR moved the map by hand
  const theme = useTheme(), mark = markFor(theme), chrome = useMemo(() => mapChrome(theme), [theme]);
  const walked = walkedColor(theme === "dark", mark.live);
  const wayColor = mark.visited;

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
    if (!me || !key || document.visibilityState !== "visible" || !needWay(asked.current, { ...me, key }, Date.now(), offRoad.current)) return;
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

  useEffect(() => { if (map) drawDay(map, d, { mark, chrome, walked }); }, [map, d, mark, chrome, walked]);
  const drawn = useRef<{ lon: number; lat: number } | null>(null), turned = useRef<number | null>(null);
  turned.current = deg;
  useEffect(() => { // after the layers above, so the marker is on top and the way is under the shops
    if (!map) return;
    const line = ahead && ahead.off < OFF_M ? ahead.path : roadLine(shown);
    setLayer(map, "sr-way", fc(line.length > 1 ? [lineFeature(line)] : []), [{ id: "sr-way-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": wayColor, "line-width": 6, "line-opacity": 0.85 } }]);
    map.moveLayer("sr-way-l", "sr-path-l");
    setLayer(map, "sr-here", hereAt(drawn.current ?? me ?? d.path.at(-1) ?? null, turned.current), hereLayers("sr-here", walked, chrome.markerStroke));
  }, [map, d, me, ahead, shown, chrome, walked, wayColor]);
  useEffect(() => { // the marker glides to the new position; a long jump (a gap in the signal) is not played as a move
    if (!map || !me) return;
    const from = drawn.current, still = !from || metres(from, me) > 300 || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let id = 0;
    const t0 = performance.now();
    const step = () => {
      const k = still ? 1 : Math.min(1, (performance.now() - t0) / 900);
      drawn.current = glide(from ?? me, me, k);
      (map.getSource("sr-here") as GeoJSONSource | undefined)?.setData(hereAt(drawn.current, deg));
      if (k < 1) id = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(id);
  }, [map, me, deg]);

  const goalLon = goal?.lon, goalLat = goal?.lat, fittedTo = useRef("");
  useEffect(() => { // the camera, as in a ride app: the whole way until the SR moves the map or asks for their own place
    if (!map || !me || !follow) return;
    if (follow === "me") return void map.easeTo({ center: [me.lon, me.lat], zoom: Math.max(map.getZoom(), 16), bearing: headUp && deg != null ? deg : 0 });
    const view = map.getBounds(), now = `${key} ${!!shown}`;
    if (fittedTo.current === now && inView(me, [view.getWest(), view.getSouth(), view.getEast(), view.getNorth()])) return;
    fittedTo.current = now;
    fitTo(map, [[me.lon, me.lat], ...(goalLon == null || goalLat == null ? [] : [[goalLon, goalLat] as [number, number]]), ...((shown?.path ?? []) as [number, number][])], 70, 16); // 70: clear of the zoom buttons
  }, [map, me, follow, key, shown, goalLon, goalLat, headUp, deg]);
  const fitted = useRef(false);
  useEffect(() => { // until the phone has found its position: the market
    if (!map || fitted.current || fittedTo.current) return;
    fitted.current = true;
    fitTo(map, [...d.shops.map((s) => [s.lon, s.lat] as [number, number]), ...startPoint(d.market).features.map((f) => (f.geometry as GeoJSON.Point).coordinates as [number, number]), ...fencePoints(d.market?.fence), ...d.path.map((p) => [p.lon, p.lat] as [number, number])], 40, 16); // one salesman on foot: street level
  }, [map, d]);

  const wholeRoute = () => {
    if (!map) return;
    setFollow(null);
    map.setBearing(0);
    fitTo(map, [...d.shops.map((s) => [s.lon, s.lat] as [number, number]), ...((d.plan_paths ?? []).flat() as [number, number][]), ...(me ? [[me.lon, me.lat] as [number, number]] : [])], 50, 16);
  };
  const done = progress(d.shops);
  const near = ahead && ahead.off < OFF_M ? ahead.share : 1; // on the road the distance shrinks without asking the road server
  const placeName = goal && (goal.key === "start" ? d.market?.name : goal.name);

  const choose = (id: number) => { setChosen(id); setFollow("all"); setMore(false); };
  if (!d.market) return null;
  const wayText = goal && (
    <>
      {shown ? <><strong className="text-ink" data-testid="way-km">{distanceText(shown.km * near, t, lang)}</strong>, {shown.minutes == null ? t("wayStraight") : digits(t("wayMin", { min: String(Math.ceil(shown.minutes * near)) }), lang)}</> : me ? `${t("loading")}…` : t("wayFinding")}
      {!tapped && live && Date.now() - live.ts > 120_000 && <span className="block" data-testid="way-old">{digits(t("wayOld", { m: String(minutesSince(new Date(live.ts).toISOString(), Date.now())) }), lang)}</span>}
      {!tapped && live && live.accuracy > 100 && <span className="block">{digits(t("wayRough", { m: String(Math.round(live.accuracy)) }), lang)}</span>}
    </>
  );
  return (
    <div className="lg:mx-auto lg:max-w-[760px]">
      <div className="ap-map relative">
        <MapView onReady={(m) => { setMap(m); m.on("click", (e) => click.current(e)); m.on("dragstart", () => setFollow(null)); m.on("movestart", (e) => { if ((e as { originalEvent?: Event }).originalEvent) setFollow(null); }); }} className={`h-[52dvh] min-h-[320px] ${d.demo ? "[&_canvas]:!cursor-pointer" : ""}`} label={t("myRoute")} />
        <div className="ap-top"><div>{top}</div></div>
        <div className="ap-mapkeys">
          {me && <button type="button" className="ap-round" aria-pressed={follow === "me"} aria-label={t(follow === null ? "wayResume" : "wayMe")} data-testid="way-me" onClick={() => setFollow("me")}><Glyph name="go" /></button>}
          <button type="button" className="ap-round" aria-label={t("mapMore")} data-testid="map-more" onClick={() => setMore(true)}><Glyph name="more" /></button>
        </div>
      </div>
      <div className="ap-sheet pb-[calc(88px+env(safe-area-inset-bottom))]" data-testid="today-sheet">
        <div className="ap-grab" />
        {d.demo && <div className="mb-3"><Notice>{t("demoHelp")}</Notice></div>}
        {problem && <div className="mb-3"><ErrorBox error={problem} /></div>}
        {sheet(goal && placeName ? { name: placeName, shop: d.shops.find((s) => String(s.id) === goal.key) ?? null, way: wayText } : null)}
        {d.demo && next && <div className="mt-3"><Button size="lg" kind="secondary" loading={busy} testId="demo-next" onClick={() => send("step", { shop_id: next.id })}>{t("demoNext", { shop: next.name })}</Button></div>}
      </div>
      <Drawer open={more} onOpenChange={setMore} showSwipeHandle>
        <DrawerContent lang={lang}>
          <DrawerHeader><DrawerTitle>{t("myRoute")}</DrawerTitle></DrawerHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
            {!!done.n && <p className="ap-text" data-testid="progress">{digits(t("wayDone", done), lang)}</p>}
            {me && goal && <button type="button" className="ap-row" data-testid="way-all" onClick={() => { fittedTo.current = ""; map?.setBearing(0); setFollow("all"); setMore(false); }}><Glyph name="route" />{t("wayAll")}</button>}
            {d.shops.length > 1 && <button type="button" className="ap-row" data-testid="way-route" onClick={() => { wholeRoute(); setMore(false); }}><Glyph name="map" />{t("wayRoute")}</button>}
            {me && <button type="button" className="ap-row" data-testid="way-up" onClick={() => { setHeadUp(!headUp); setFollow("me"); setMore(false); }}><Glyph name="go" />{t(headUp ? "wayNorth" : "wayHeading")}</button>}
            {d.demo && <button type="button" className="ap-row" disabled={busy || !d.path.length} data-testid="demo-reset" onClick={() => send("reset", {})}><Glyph name="undo" />{t("demoReset")}</button>}
            <ol className="mt-3" data-testid="route-shops">
              {d.shops.map((s, i) => (
                <li key={s.id}><button type="button" className="ap-row" disabled={busy} aria-pressed={goal?.key === String(s.id)} onClick={() => (d.demo ? send("step", { shop_id: s.id }) : choose(s.id))}>
                  <StopDot n={i + 1} state={s.visited ? "done" : s.id === next?.id ? "now" : s.moved_from ? "moved" : "left"} />
                  <span className="min-w-0 flex-1 break-words">{s.name}{s.area && <span className="ap-detail block">{s.area}</span>}</span>{s.visited && <span className="ap-detail">{t("keyVisited")}</span>}
                </button></li>
              ))}
            </ol>
            <MapLegend title={t("mapKey")} items={[{ color: mark.visited, label: t("keyVisited") }, { color: mark.depot, label: t("keyNoOrder") }, { color: mark.pending, label: t("keyPending") }, { color: mark.dealer, label: t("keyNext") }, { color: mark.visited, label: t("keyDone") }, { color: walked, label: t("keyHere") }, { color: wayColor, label: t("keyWay") }, { color: walked, label: t("keyWalked") }, { color: mark.depot, label: t("keyStart") }, { color: mark.chain, label: t("keyPlan"), dashed: true }, ...(d.market?.fence ? [{ color: mark.depot, label: t("keyFence"), dashed: true }] : [])]} />
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
