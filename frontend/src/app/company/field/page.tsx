"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { MapView, setLayer } from "@/components/MapView";
import { PlaceSearch } from "@/components/PlaceSearch";
import { useSession } from "@/components/Shell";
import { TagBadge } from "@/components/Tag";
import { Button, Card, Empty, ErrorBox, Field, Loading, Notice, Page, Table, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { areaText, findPlace } from "@/lib/place";
import { EMPTY_MARKET, hhmm, marketBody, startPoint, type MarketForm } from "@/lib/field";
import type { Place } from "@/lib/places";
import { markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

type Market = { id: number; name: string; lat: number; lon: number; start_radius_m: number; work_start: string | null; work_end: string | null; fence_source: string | null; source_tag: string; routes: number; shops: number };

function NewMarket({ onDone }: { onDone: () => void }) {
  const mark = markFor(useTheme());
  const [f, setF] = useState<MarketForm>(EMPTY_MARKET);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof MarketForm) => (e: React.ChangeEvent<HTMLInputElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const [map, setMap] = useState<MLMap | null>(null);
  const [suggested, setSuggested] = useState(""); // the name the search filled in; a name the user typed is never replaced
  useEffect(() => { // the start dot follows the search, a map click and typed numbers alike
    if (map) setLayer(map, "start", startPoint(f), [{ id: "start-dot", type: "circle", paint: { "circle-radius": 8, "circle-color": mark.factory, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } }]);
  }, [map, f, mark]);
  const [where, setWhere] = useState(""); // the area of the clicked point
  const [added, setAdded] = useState(0); // a new number empties the search box after a save
  const onPick = (p: Place) => {
    setF((x) => ({ ...x, name: !x.name.trim() || x.name === suggested ? p.name : x.name, lat: String(p.lat), lon: String(p.lon) }));
    setSuggested(p.name);
    map?.jumpTo({ center: [p.lon, p.lat], zoom: 16 });
  };
  const onMap = (m: MLMap) => {
    setMap(m);
    m.on("click", (e: MapMouseEvent) => {
      setF((p) => ({ ...p, lat: e.lngLat.lat.toFixed(6), lon: e.lngLat.lng.toFixed(6) }));
      setWhere("");
      void findPlace({ lon: e.lngLat.lng, lat: e.lngLat.lat }).then((p) => setWhere(p.known ? `${p.near ? `${p.near.name}, ${p.near.m} m away · ` : ""}${areaText(p)}` : "Outside the area we have boundaries for."), () => setWhere("The area could not be looked up."));
    });
  };
  return (
    <Card title="Add a market" aside="The starting point is where SRs check in each morning">
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = marketBody(f);
          if (!r.ok) return setMsg(r.error);
          setBusy(true);
          try {
            await api("/field/markets", { method: "POST", json: r.body });
            setF(EMPTY_MARKET);
            setAdded((n) => n + 1);
            setMsg(null);
            onDone();
          } catch (err) {
            setMsg((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="sm:col-span-2 lg:col-span-3"><PlaceSearch key={added} onPick={onPick} /></div>
        <Field label="Market name"><input className={inputCls} value={f.name} onChange={set("name")} data-testid="market-name" /></Field>
        <Field label="Latitude" hint="Filled by the search or a click on the map"><input className={inputCls} inputMode="decimal" value={f.lat} onChange={set("lat")} data-testid="market-lat" /></Field>
        <Field label="Longitude"><input className={inputCls} inputMode="decimal" value={f.lon} onChange={set("lon")} data-testid="market-lon" /></Field>
        <Field label="Start radius (m)" hint="Empty = company default"><input className={inputCls} inputMode="numeric" value={f.radius} onChange={set("radius")} /></Field>
        <Field label="Work starts"><input className={inputCls} type="time" value={f.start} onChange={set("start")} /></Field>
        <Field label="Work ends"><input className={inputCls} type="time" value={f.end} onChange={set("end")} /></Field>
        <div className="sm:col-span-2 lg:col-span-3"><MapView onReady={onMap} className="h-[260px]" center={[91.87, 24.9]} zoom={9} />{where && <p role="status" className="mt-1 text-sm text-ink-2" data-testid="market-area">{where}</p>}</div>
        <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-3">
          <Button type="submit" disabled={busy} testId="market-add">{busy ? "Saving…" : "Add market"}</Button>
          {msg && <span className="text-sm text-rose-700" role="alert">{msg}</span>}
        </div>
      </form>
    </Card>
  );
}

export default function CompanyFieldPage() {
  const { readOnly } = useSession();
  const { data, error, loading, reload } = useApi<Market[]>("/field/markets");
  return (
    <Page title="Markets" icon="info" intro="A market has a starting point, working hours and a fence. Its routes list the shops in visit order.">
      {readOnly && <Notice>The demo company is read-only. Sign in with your own company to add markets.</Notice>}
      {error && <ErrorBox error={error} />}
      {!data && loading && <Loading what="Loading markets" />}
      {data && data.length === 0 && <Empty title="No markets yet">Add your first market below, then give it routes on the Field routes tab.</Empty>}
      {data && data.length > 0 && (
        <Table
          testId="markets"
          head={["Market", "Start point", "Radius", "Hours", "Routes", "Shops", "Fence", "Source"]}
          align={["left", "left", "right", "left", "right", "right", "left", "left"]}
          rows={data.map((m) => [
            <Link key={m.id} href={`/company/field/routes?market=${m.id}`} className="font-medium text-teal-800 hover:underline">{m.name}</Link>,
            `${m.lat.toFixed(4)}, ${m.lon.toFixed(4)}`,
            `${m.start_radius_m} m`,
            m.work_start ? `${hhmm(m.work_start)}–${hhmm(m.work_end)}` : "–",
            m.routes, m.shops,
            m.fence_source ?? "none yet",
            <TagBadge key="t" tag={m.source_tag} source="Entered by your team" />,
          ])}
        />
      )}
      {!readOnly && <NewMarket onDone={reload} />}
    </Page>
  );
}
