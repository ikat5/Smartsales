"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { useSession } from "@/components/Shell";
import { MapView, arrowLayer, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { StatusPill } from "@/components/kit/status-pill";
import { TagBadge } from "@/components/Tag";
import { Button, Card, Empty, ErrorBox, Loading, Notice, Page, Stat, Table, inputCls } from "@/components/ui";
import { statusFor } from "@/lib/status";
import { api } from "@/lib/api";
import { fc } from "@/lib/supply";
import { agoLabel, coveredAreas, fencePoints, hhmm, pathLine, shopPoints, srPoints, type LiveSr, type SrDay } from "@/lib/tracking";
import { useApi } from "@/lib/useApi";

const REFRESH_MS = 30_000, DEMO_REFRESH_MS = 4_000; // a demo is watched click by click
const dot = (id: string, color: string | unknown[], r = 6) => ({ id, type: "circle", paint: { "circle-radius": r, "circle-color": color, "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });

// Same colours as the layers below; problems are red (NFR-08).
const KEY = [["#2563eb", "Salesman, inside the market"], ["#dc2626", "Salesman, outside the market"], ["#16a34a", "Shop visited"], ["#f59e0b", "Visit outside the market"], ["#e11d48", "Shop not visited"], ["#0f766e", "Way the salesman went"]];

export default function CompanyFieldLivePage() {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const { readOnly } = useSession();
  const [picked, setSel] = useState<number | null>(null);
  const [toggling, setToggling] = useState<string | null>(null); // "" while saving, else the error
  const [map, setMap] = useState<MLMap | null>(null);
  const fitted = useRef<string | null>(null);
  const live = useApi<{ day: string; demo: boolean; srs: LiveSr[] }>(`/field/live${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  const demo = !!live.data?.demo;
  const sel = picked ?? (q && live.data?.srs.length === 1 ? live.data.srs[0].salesman_id : null); // a number finds one person: show the day at once
  const day = useApi<SrDay>(sel ? `/field/live/${sel}` : null);
  const reloadLive = live.reload, reloadDay = day.reload;

  useEffect(() => {
    const id = setInterval(() => { reloadLive(); reloadDay(); }, demo ? DEMO_REFRESH_MS : REFRESH_MS);
    return () => clearInterval(id);
  }, [reloadLive, reloadDay, demo]);

  const srs = live.data?.srs;
  const d = sel ? day.data : undefined;
  useEffect(() => {
    if (!map || !srs) return;
    setLayer(map, "fence", fc(d?.fence ? [{ type: "Feature", geometry: d.fence, properties: {} }] : []), [{ id: "fence-l", type: "line", paint: { "line-color": "#64748b", "line-width": 1.5, "line-dasharray": [3, 2] } }]);
    setLayer(map, "srs", srPoints(srs, sel), [dot("srs-c", ["case", ["==", ["get", "out"], 1], "#dc2626", "#2563eb"], 8), nameLayer("srs-t", 1.2)]);
    setLayer(map, "path", pathLine(d?.path ?? []), [{ id: "path-l", type: "line", paint: { "line-color": "#0f766e", "line-width": 3 } }, arrowLayer("path-a", "#0f766e")]);
    setLayer(map, "visited", shopPoints(d?.visits.filter((v) => !v.outside) ?? []), [dot("visited-c", "#16a34a"), nameLayer("visited-t")]);
    setLayer(map, "outside", shopPoints(d?.visits.filter((v) => v.outside) ?? []), [dot("outside-c", "#f59e0b", 7), nameLayer("outside-t")]);
    setLayer(map, "missed", shopPoints(d?.adherence?.missed ?? []), [dot("missed-c", "#e11d48"), nameLayer("missed-t")]);
    const key = `${sel ?? "all"}${demo && sel ? d?.path.length : ""}`; // fit once per selection (in a demo: per move); the refresh must not fight the user's panning
    if (fitted.current !== key && (sel == null || d)) {
      fitted.current = key;
      fitTo(map, [...fencePoints(d?.fence), ...(d?.path.map((p) => [p.lon, p.lat] as [number, number]) ?? []), ...srPoints(srs, sel).features.map((f) => (f.geometry as GeoJSON.Point).coordinates as [number, number])]);
    }
  }, [map, srs, d, sel, demo]);

  const search = (e: React.FormEvent) => { e.preventDefault(); setQ(typed.trim()); setSel(null); };
  const now = Date.now();
  async function setDemo(on: boolean) {
    setToggling("");
    try {
      await api("/field/settings/demo-mode", { method: "PUT", json: { on } });
      reloadLive();
      setToggling(null);
    } catch (e) { setToggling((e as Error).message); }
  }
  return (
    <Page title="Live map" icon="info" intro="Where each salesman is now, found by name list or mobile number. Positions refresh every 30 seconds.">
      {live.data && !readOnly && (
        <Notice kind={demo ? "warn" : "info"}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{demo ? <><b>Demo mode is on.</b> Salesmen move by clicks on their own route map. These positions are marked &quot;simulated&quot;, and this page refreshes every few seconds.</> : <><b>Presentation?</b> In demo mode a salesman moves by clicks on the route map instead of GPS.</>}</span>
            <Button kind="secondary" loading={toggling === ""} testId="demo-toggle" onClick={() => setDemo(!demo)}>{demo ? "Turn demo mode off" : "Turn demo mode on"}</Button>
          </div>
        </Notice>
      )}
      {toggling && <ErrorBox error={toggling} />}
      <form onSubmit={search} className="mb-3 flex flex-wrap gap-2">
        <input className={`${inputCls} min-w-0 flex-1`} type="tel" inputMode="tel" value={typed} onChange={(e) => setTyped(e.target.value)}
          placeholder="Search by mobile, e.g. 01712345678" aria-label="Search salesman by mobile number" data-testid="live-search" />
        <Button type="submit" testId="live-search-go">Search</Button>
        {q && <Button kind="secondary" onClick={() => { setTyped(""); setQ(""); }}>Show all salesmen today</Button>}
      </form>
      {live.error ? <ErrorBox error={live.error} onRetry={live.reload} /> : !srs ? <Loading what="Live map" /> : (
        <>
          <p role="status" className="sr-only">{srs.length} salesmen shown, {srs.filter((s) => s.outside_fence).length} outside the market. Updated every {demo ? 4 : 30} seconds.</p>
          <MapView onReady={setMap} className="h-[320px] sm:h-[460px]" />
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-700" aria-label="Map key">
            {KEY.map(([color, word]) => <li key={word} className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 rounded-full" style={{ background: color }} />{word}</li>)}
          </ul>
          {srs.length === 0 ? (
            <Empty title={q ? "No salesman has this mobile number" : "No salesman is on the map yet"}>
              {q ? "Check the number, or clear the search." : "Salesmen assigned to a market today, or who sent a location today, show here."}
            </Empty>
          ) : (
            <Card title={`${q ? "Search result" : "Salesmen today"} (${srs.length})`} className="mt-3">
              <Table head={["Salesman", "Mobile", "Market", "Last location", ""]} testId="live-list" rows={srs.map((s) => [
                s.name ?? `#${s.salesman_id}`, s.phone ?? "–", s.market ?? "–",
                <span key="l">{agoLabel(s.last_ping_at, now)}{s.last_ping_at && <TagBadge tag={s.source_tag} />}<span className="ml-2 inline-flex flex-wrap gap-1">{!s.checked_in && s.assigned && <StatusPill status="watch" label="Not checked in" />}{s.outside_fence ? <StatusPill status="problem" label="Outside the market" /> : s.checked_in && <StatusPill status="good" label="In market" />}</span></span>,
                <Button key="b" kind={s.salesman_id === sel ? "primary" : "secondary"} onClick={() => setSel(s.salesman_id)}>Show day</Button>])} />
            </Card>
          )}
          {sel && (day.error ? <ErrorBox error={day.error} onRetry={day.reload} /> : !d ? <Loading what="Today's path" /> : <DayCard d={d} />)}
        </>
      )}
    </Page>
  );
}

function DayCard({ d }: { d: SrDay }) {
  const a = d.adherence;
  return (
    <Card title={`${d.sr.name ?? `#${d.sr.id}`}: today's path`} className="mt-3">
      <div className="mb-2 text-xs text-slate-600">{d.market ?? "No market assigned today"} · {d.path.length} location points
        {d.path.length > 0 && ` · last at ${hhmm(d.path[d.path.length - 1].ts)}`}</div>
      {d.areas.some((x) => x.visited) && <p className="mb-3 text-sm" data-testid="areas"><b>Area covered:</b> {coveredAreas(d.areas)}</p>}
      {a ? (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="Planned shops visited" value={`${a.visited} of ${a.planned}`} sub={a.share == null ? undefined : `${Math.round(a.share * 100)} %`} />
            <Stat label="In route order" value={a.in_order ? "Yes" : "No"} />
            <Stat label="Visits outside the market" value={a.outside} status={statusFor(a.outside, { problem: 0 }, "lower")} />
          </div>
          {a.missed.length > 0 && <Notice kind="warn">Not visited yet: {a.missed.map((m) => m.name ?? `#${m.shop_id}`).join(", ")}</Notice>}
        </>
      ) : <Notice>No market is assigned today, so there is no planned route to compare with.</Notice>}
      {d.visits.length > 0 ? (
        <Table head={["Time", "Shop (visit order)", "Status"]} rows={d.visits.map((v) => [hhmm(v.ts), v.name ?? `#${v.shop_id}`, v.outside ? <StatusPill key="s" status="problem" label="Outside the assigned market" /> : <StatusPill key="s" status="good" label="Inside market" />])} />
      ) : <div className="mt-2 text-sm text-slate-600">No shop visits recorded today.</div>}
    </Card>
  );
}
