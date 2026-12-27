"use client";
import type { Map as MLMap } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { drawDay, hereAt, hereLayers } from "@/components/dayLayers";
import { MapLegend } from "@/components/kit/map-legend";
import { StatusPill } from "@/components/kit/status-pill";
import { MapView, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { TagBadge } from "@/components/Tag";
import { Button, Card, Empty, ErrorBox, Field, LinkButton, Loading, Notice, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { LIVE_STATE, livePoints, minutesSince, type Live, type LiveDay, type LiveMan } from "@/lib/live";
import { mapChrome } from "@/lib/mapTheme";
import { digits } from "@/lib/order";
import { percent } from "@/lib/routeMap";
import { fc, markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { hhmm } from "@/lib/tracking";
import { useApi } from "@/lib/useApi";

const EVERY_MS = 20_000;
const WHAT = ["phone", "network", "other"] as const;

/** The dealer heard why there is no contact. */
function Incident({ man }: { man: LiveMan }) {
  const { t } = useLang();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save(what: (typeof WHAT)[number]) {
    if (what === "other" && !note.trim()) return setProblem(t("probNeed"));
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/live/${man.id}/incident`, { method: "POST", json: { what, note } });
      setNote("");
      toast.success(t("liveNoted"));
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <div className="space-y-2" data-testid="incident">
      <p className="font-semibold text-ink">{t("liveWhy")}</p>
      <Field label={t("returnNote")}><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="incident-note" /></Field>
      <div className="flex flex-wrap gap-2">{WHAT.map((w) => <Button key={w} kind="secondary" size="lg" disabled={busy} onClick={() => save(w)} testId={`incident-${w}`}>{t(`live_${w}`)}</Button>)}</div>
      {problem && <ErrorBox error={problem} />}
    </div>
  );
}

export default function DealerLivePage() {
  const { t, lang } = useLang();
  const live = useApi<Live>("/trade/dealer/live");
  const [chosen, setChosen] = useState<number | null>(null);
  const day = useApi<LiveDay>(chosen ? `/trade/dealer/live/${chosen}` : null);
  const [map, setMap] = useState<MLMap | null>(null);
  const theme = useTheme(), mark = markFor(theme), chrome = useMemo(() => mapChrome(theme), [theme]);
  const walked = theme === "dark" ? mark.live : "#1d4ed8";
  const more = live.reload, moreDay = day.reload;
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") { more(); moreDay(); } }, EVERY_MS);
    return () => clearInterval(id);
  }, [more, moreDay]);

  const men = live.data?.salesmen, d = day.data, fitted = useRef("");
  useEffect(() => {
    if (!map || !men) return;
    drawDay(map, chosen && d ? d.map : { demo: false, market: null, shops: [], path: [] }, { mark, chrome, walked });
    setLayer(map, "live-men", chosen ? fc([]) : livePoints(men), [
      { id: "live-men-c", type: "circle", paint: { "circle-radius": 10, "circle-color": ["case", ["==", ["get", "old"], 1], mark.other, walked], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 3 } },
      nameLayer("live-men-t", 1.3),
    ]);
    const m = chosen && d ? d.salesman : null, place = m?.lon != null && m.lat != null ? { lon: m.lon, lat: m.lat } : null;
    setLayer(map, "live-here", hereAt(place, m?.state === "online" ? m.heading : null), hereLayers("live-here", m?.state === "online" ? walked : mark.other, chrome.markerStroke));
    const view = `${chosen ?? "all"} ${chosen ? !!d : ""}`;
    if (fitted.current === view || (chosen && !d)) return; // once per choice: later updates must not move the map under the dealer's hand
    fitted.current = view;
    fitTo(map, chosen && d ? [...d.map.shops.map((s) => [s.lon, s.lat] as [number, number]), ...(place ? [[place.lon, place.lat] as [number, number]] : [])]
      : men.filter((x) => x.lon != null && x.lat != null).map((x) => [x.lon!, x.lat!] as [number, number]), 60, 15);
  }, [map, men, d, chosen, mark, chrome, walked]);
  const open = useRef<(id: number) => void>(() => {});
  open.current = (id) => setChosen(id);

  const page = (body: React.ReactNode) => <Page title={t("liveTitle")} intro={t("liveIntro")} back={{ href: "/dealer", label: t("today") }}>{body}</Page>;
  if (live.error && !live.data) return page(<ErrorBox error={live.error} onRetry={live.reload} />);
  if (!live.data || !men) return page(<Loading what={t("liveTitle")} />);
  if (!men.length) return page(<Empty title={t("liveNobody")} />);
  const n = (k: Parameters<typeof t>[0], v: Record<string, string | number>) => digits(t(k, v), lang);
  const at = live.data.at;
  return page(
    <>
      {live.error && <ErrorBox error={live.error} onRetry={live.reload} />}
      {day.error && <ErrorBox error={day.error} onRetry={day.reload} />}
      <Card>
        <MapView onReady={(m) => { setMap(m); m.on("click", "live-men-c", (e) => open.current(Number(e.features?.[0]?.properties.id))); }} className="h-[50dvh] min-h-[320px]" label={t("liveTitle")} />
        {chosen && <div className="mt-2"><Button kind="secondary" size="lg" onClick={() => setChosen(null)} testId="live-all">{t("liveAll")}</Button></div>}
        <MapLegend title={t("mapKey")} items={[{ color: walked, label: t("liveKeyNow") }, { color: mark.other, label: t("liveKeyOld") }, ...(chosen ? [{ color: mark.visited, label: t("keyVisited") }, { color: mark.depot, label: t("keyNoOrder") }, { color: mark.pending, label: t("keyPending") }, { color: mark.dealer, label: t("keyNext") }, { color: walked, label: t("keyWalked") }, { color: mark.chain, label: t("keyPlan"), dashed: true }] : [])]} />
      </Card>
      <ul className="space-y-3">
        {men.map((m) => {
          const s = LIVE_STATE[m.state], ago = m.seen_at ? minutesSince(m.seen_at, at) : null;
          return (
            <li key={m.id} data-testid="live-man">
              <Card>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold text-ink">{m.name}{m.market && <span className="font-normal text-ink-2"> · {m.market}</span>}</h2>
                    <StatusPill status={s.status} label={t(s.label)} testId="live-state" />
                  </div>
                  {m.shops > 0 && <p className="text-ink">{n("wayDone", { done: m.done, n: m.shops, left: m.shops - m.done, pct: percent(m.done, m.shops) })}{m.next_shop && m.state !== "finished" && ` ${t("intNext", { shop: m.next_shop })}`}</p>}
                  {m.state === "no_contact" && <Notice kind="warn">{ago == null ? t("liveNever") : n("liveSilent", { m: ago })}</Notice>}
                  {m.seen_at && <p className="text-ink-2">{n("liveSeen", { time: hhmm(m.seen_at), m: ago ?? 0 })}</p>}
                  {m.last_at && <p className="text-ink-2">{n("livePlace", { time: hhmm(m.last_at), m: Math.round(m.accuracy ?? 0) })} {m.source_tag && m.source_tag !== "real" && <TagBadge tag={m.source_tag} />}</p>}
                  {!!m.waiting && <p className="text-ink">{n("liveWaiting", { n: m.waiting })}</p>}
                  {!!m.refused && <p className="text-ink">{n("liveRefused", { n: m.refused })}</p>}
                  <div className="flex flex-wrap gap-2">
                    {m.market && <Button size="lg" kind={chosen === m.id ? "primary" : "secondary"} onClick={() => setChosen(m.id)} testId="live-open">{t("liveOpen")}</Button>}
                    {m.phone && <a className="inline-flex min-h-12 items-center rounded-xl border border-hairline px-4 font-medium text-ink" href={`tel:${m.phone}`}>{t("liveCall")}</a>}
                  </div>
                  {m.state === "no_contact" && (
                    <>
                      <Incident man={m} />
                      <div className="flex flex-wrap gap-2">
                        <LinkButton href="/dealer/plan" kind="secondary" size="lg">{t("liveHandOver")}</LinkButton>
                        <LinkButton href="/dealer/stock" kind="secondary" size="lg">{t("liveStock")}</LinkButton>
                      </div>
                      <p className="text-sm text-ink-2">{t("liveStockHelp")}</p>
                    </>
                  )}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    </>,
  );
}
