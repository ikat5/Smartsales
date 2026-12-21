"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { MapView, setLayer } from "@/components/MapView";
import { useSession } from "@/components/Shell";
import { Button, Card, Empty, ErrorBox, Field, Loading, Notice, Page, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { move, parseGeoJsonText, routeGeoJson, type MarketDetail, type RouteShop } from "@/lib/field";
import { paletteFor } from "@/lib/palette";
import { useTheme } from "@/lib/theme";
import { markFor } from "@/lib/supply";
import { useApi } from "@/lib/useApi";

type MarketRow = { id: number; name: string };
type ShopHit = { id: number; ext_id: string; name: string | null; owner_name: string | null; phone: string | null };

function RouteMap({ detail }: { detail: MarketDetail }) {
  const theme = useTheme(), mark = markFor(theme), COLORS = paletteFor(theme);
  const map = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const data = routeGeoJson(detail);
    const color: unknown = ["match", ["get", "route"], 0, COLORS[0], 1, COLORS[1], 2, COLORS[2], 3, COLORS[3], COLORS[4]];
    setLayer(m, "field-route", data, [
      { id: "fence-fill", type: "fill", filter: ["==", ["get", "kind"], "fence"], paint: { "fill-color": mark.chain, "fill-opacity": 0.12 } },
      { id: "fence-line", type: "line", filter: ["==", ["get", "kind"], "fence"], paint: { "line-color": mark.chain, "line-width": 2, "line-dasharray": [2, 2] } },
      { id: "route-line", type: "line", filter: ["==", ["get", "kind"], "route"], paint: { "line-color": color, "line-width": 2 } },
      { id: "shop-dot", type: "circle", filter: ["==", ["get", "kind"], "shop"], paint: { "circle-radius": 4, "circle-color": color, "circle-stroke-color": "#fff", "circle-stroke-width": 1 } },
      { id: "start-dot", type: "circle", filter: ["==", ["get", "kind"], "start"], paint: { "circle-radius": 8, "circle-color": mark.factory, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } },
    ]);
    const pts = data.features.flatMap((f) => (f.geometry.type === "Point" ? [f.geometry.coordinates] : f.geometry.type === "Polygon" ? f.geometry.coordinates[0] : []));
    const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    m.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 40, maxZoom: 15, duration: 0 });
  }, [detail, ready, COLORS, mark.chain, mark.factory]);
  return <MapView className="h-[320px] sm:h-[420px]" onReady={(m) => { map.current = m; setReady(true); }} />;
}

function ShopEditor({ routeId, shops, onSaved }: { routeId: number; shops: RouteShop[]; onSaved: () => void }) {
  const [list, setList] = useState<{ id: number; label: string }[]>(shops.map((s) => ({ id: s.shop_id, label: `${s.ext_id} ${s.name ?? ""}` })));
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ShopHit[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const search = async () => {
    try {
      setHits(await api<ShopHit[]>(`/field/shops?q=${encodeURIComponent(q)}`));
      setMsg(null);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div className="space-y-3">
      <ol className="space-y-1 text-sm">
        {list.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2">
            <span className="w-6 text-right text-slate-500">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <Button kind="secondary" onClick={() => setList(move(list, i, -1))} disabled={i === 0}>↑</Button>
            <Button kind="secondary" onClick={() => setList(move(list, i, 1))} disabled={i === list.length - 1}>↓</Button>
            <Button kind="secondary" onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</Button>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <input className={inputCls} placeholder="Find a shop by name or ID" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button kind="secondary" onClick={search}>Search</Button>
      </div>
      {hits.map((h) => (
        <div key={h.id} className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 truncate">{h.ext_id} {h.name} {h.owner_name && `· ${h.owner_name}`} {h.phone && `· ${h.phone}`}</span>
          <Button kind="secondary" disabled={list.some((s) => s.id === h.id)} onClick={() => setList([...list, { id: h.id, label: `${h.ext_id} ${h.name ?? ""}` }])}>Add</Button>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button
          onClick={async () => {
            try {
              await api(`/field/routes/${routeId}/shops`, { method: "PUT", json: { shop_ids: list.map((s) => s.id) } });
              setMsg(null);
              onSaved();
            } catch (e) {
              setMsg((e as Error).message);
            }
          }}
        >
          Save shop order
        </Button>
        {msg && <span className="text-sm text-rose-700" role="alert">{msg}</span>}
      </div>
    </div>
  );
}

function MarketView({ id, readOnly }: { id: number; readOnly: boolean }) {
  const COLORS = paletteFor(useTheme()).slice(0, 5);
  const { data, error, loading, reload } = useApi<MarketDetail>(`/field/markets/${id}`);
  const [route, setRoute] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setMsg(null);
      reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  if (error) return <ErrorBox error={error} />;
  if (!data) return loading ? <Loading what="Loading market" /> : null;
  return (
    <div className="space-y-4">
      <RouteMap detail={data} />
      <p className="text-sm text-slate-600" data-testid="fence-state">
        Fence: {data.fence ? (data.fence_source === "upload" ? "uploaded GeoJSON" : "automatic, around the route shops") : "none yet; add route shops or upload a GeoJSON polygon"}.
        Start point is the large dot ({data.start_radius_m} m).
      </p>
      {msg && <ErrorBox error={msg} />}
      {!readOnly && (
        <Card title="Fence">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Upload a GeoJSON polygon" hint="Replaces the automatic fence">
              <input
                type="file" accept=".geojson,.json,application/geo+json,application/json" className={inputCls}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  file.text().then((t) => {
                    const r = parseGeoJsonText(t);
                    if (!r.ok) return setMsg(r.error);
                    act(() => api(`/field/markets/${id}/fence`, { method: "PUT", json: r.body }));
                  });
                }}
              />
            </Field>
            {data.fence_source === "upload" && <Button kind="secondary" onClick={() => act(() => api(`/field/markets/${id}/fence`, { method: "DELETE" }))}>Use the automatic fence</Button>}
          </div>
        </Card>
      )}
      {data.routes.length === 0 && <Empty title="No routes yet">Add a route, then pick its shops in visit order.</Empty>}
      {data.routes.map((r, i) => (
        <Card key={r.id} title={<span style={{ color: COLORS[i % COLORS.length] }}>{r.name} · {r.shops.length} shops</span>}
          aside={!readOnly && <Button kind="secondary" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Close" : "Edit shops"}</Button>}>
          {open === r.id ? (
            <ShopEditor routeId={r.id} shops={r.shops} onSaved={() => { setOpen(null); reload(); }} />
          ) : (
            <ol className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2" data-testid="route-shops">
              {r.shops.map((s) => (
                <li key={s.shop_id} className="truncate"><span className="mr-2 text-slate-500">{s.seq}.</span>{s.name ?? s.ext_id}{s.owner_name && ` · ${s.owner_name}`}{s.phone && ` · ${s.phone}`}</li>
              ))}
            </ol>
          )}
        </Card>
      ))}
      {!readOnly && (
        <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (route.trim()) act(async () => { await api(`/field/markets/${id}/routes`, { method: "POST", json: { name: route } }); setRoute(""); }); }}>
          <Field label="New route name"><input className={inputCls} value={route} onChange={(e) => setRoute(e.target.value)} /></Field>
          <Button type="submit" kind={open ? "secondary" : "primary"}>Add route</Button>
        </form>
      )}
    </div>
  );
}

export default function CompanyFieldRoutesPage() {
  const { readOnly } = useSession();
  const { data, error, loading } = useApi<MarketRow[]>("/field/markets");
  const [pick, setPick] = useState<number | null>(null);
  useEffect(() => {
    const q = Number(new URLSearchParams(window.location.search).get("market"));
    if (q) setPick(q);
  }, []);
  const id = pick ?? data?.[0]?.id ?? null;
  return (
    <Page title="Field routes" icon="route" intro="Each market's fence, starting point and route shops in visit order.">
      {readOnly && <Notice>The demo company is read-only: you can look, not change.</Notice>}
      {error && <ErrorBox error={error} />}
      {!data && loading && <Loading what="Loading markets" />}
      {data && data.length === 0 && <Empty title="No markets yet">Add a market on the Markets tab first.</Empty>}
      {data && data.length > 0 && (
        <>
          <div className="max-w-sm"><Select label="Market" value={id ?? 0} onChange={setPick} options={data.map((m) => ({ value: m.id, label: m.name }))} testId="market-pick" /></div>
          {id !== null && <MarketView key={id} id={id} readOnly={readOnly} />}
        </>
      )}
    </Page>
  );
}
