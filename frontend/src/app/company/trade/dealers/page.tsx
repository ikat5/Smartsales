"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { RemovePerson } from "@/components/RemovePerson";
import { useSession } from "@/components/Shell";
import { Credentials } from "@/components/Credentials";
import { PlacePicker } from "@/components/ShopForm";
import { MapLegend } from "@/components/kit/map-legend";
import { TagBadge } from "@/components/Tag";
import { TerritoryMap } from "@/components/TerritoryMap";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Table, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { areaOf, emptyDealer, formOf, searchDealers, type Dealer, type DealerForm } from "@/lib/dealers";
import { newPassword } from "@/lib/password";
import type { Spot } from "@/lib/shop";
import { markFor } from "@/lib/supply";
import { companyMap, withoutPlace, type Territories } from "@/lib/territory";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

type MarketRow = { id: number; name: string; dealer_id: number | null };
const FIELDS: { key: keyof DealerForm; label: string; max: number; required?: boolean }[] = [
  { key: "code", label: "Dealer code", max: 32, required: true },
  { key: "name", label: "Name", max: 200, required: true },
  { key: "area", label: "Area", max: 120 },
  { key: "phone", label: "Phone", max: 32 },
  { key: "address", label: "Address", max: 500 },
];

export default function DealersPage() {
  const { readOnly } = useSession();
  const { data, error, reload } = useApi<Dealer[]>("/trade/dealers");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | "new" | null>(null);
  const found = searchDealers(data ?? [], q);
  const chosen = data?.find((d) => d.id === open);
  const areas = useApi<Territories>("/trade/territories"), mark = markFor(useTheme());
  const see = useMemo(() => (areas.data ? { ...companyMap(areas.data), dots: [], zones: [] } : null), [areas.data]);
  const show = (id: number) => { setOpen(id); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const lost = areas.data ? withoutPlace(areas.data) : [];

  return (
    <Page title="Dealers" icon="truck" back={{ href: "/company/trade", label: "Trade" }} ready={!!data} intro="Who buys from the company and delivers to shops. The markets you link to a dealer are its area.">
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!data && !error && <Loading what="Loading dealers" />}
      {data && (
        <>
          <Card>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 grow"><Field label="Search"><input type="search" className={inputCls} placeholder="Code, name, area or mobile" value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
              <Button onClick={() => setOpen("new")} testId="add-dealer">Add dealer</Button>
            </div>
            <p className="mt-2 text-xs text-slate-500">Many dealers at once? Upload a CSV or Excel file of the type <b>dealers</b> on the <Link href="/company/upload" className="text-teal-800 underline">Data page</Link>. Both ways fill this one list. To create a login, find the dealer and press Open.</p>
          </Card>
          {open === "new" && <DealerCard key="new" onClose={() => setOpen(null)} onSaved={(d) => { reload(); setOpen(d.id); }} />}
          {chosen && <DealerCard key={chosen.id} dealer={chosen} onClose={() => setOpen(null)} onSaved={() => { reload(); areas.reload(); }} />}
          {areas.error ? <ErrorBox error={areas.error} onRetry={areas.reload} /> : see && data.length > 0 && (
            <Card title="Dealers on the map">
              {see.dealers.length > 0 ? <>
                <TerritoryMap {...see} onDealer={show} label="Dealers on the map" className="h-[320px] sm:h-[440px]" />
                <MapLegend items={[{ color: mark.dealer, label: "Registered place; tap it to open the dealer" }, { color: mark.dealer, label: "No registered place: shown in the middle of its markets", shape: "ring" }]} />
              </> : <p className="text-ink-2">No dealer has a place or a market on the map yet.</p>}
              {lost.length > 0 && <div className="mt-3" data-testid="no-place"><p className="text-sm text-ink">{lost.length === 1 ? "1 dealer has" : `${lost.length} dealers have`} no registered place. Salesmen start work at the dealer, so set it:</p>
                <div className="mt-2 flex flex-wrap gap-2">{lost.map((x) => <Button key={x.id} kind="secondary" onClick={() => show(x.id)}>Set the place of {x.name}</Button>)}</div></div>}
            </Card>)}
          {found.length === 0 ? (
            <Empty title={data.length ? "No dealer found" : "No dealers yet"}>{data.length ? "Try another name, code or mobile number." : "Add the first dealer, or upload a list."}</Empty>
          ) : (
            <Card title={`${found.length} ${found.length === 1 ? "dealer" : "dealers"}`}>
              <Table
                testId="dealers"
                head={["Code", "Name", "Area", "Phone", "Login", "Source", ""]}
                rows={found.map((d) => [d.code, d.active === false ? `${d.name} (not active)` : d.name, areaOf(d), <span key="p" className="whitespace-nowrap">{d.phone ?? "–"}</span>, d.logins.length ? "Yes" : "No", <TagBadge key="t" tag={d.source_tag} source="Dealer list" />,
                  <span key="o" className="flex items-center gap-3"><button className="text-sm text-teal-800 underline" aria-label={`Open ${d.name}`} onClick={() => show(d.id)}>Open</button>{!readOnly && <RemovePerson kind="dealer" id={d.id} name={d.name} onRemoved={() => { setOpen(null); reload(); areas.reload(); }} />}</span>])}
              />
            </Card>
          )}
        </>
      )}
    </Page>
  );
}

/** Add a dealer, or edit one with its markets and logins. */
function DealerCard({ dealer, onClose, onSaved }: { dealer?: Dealer; onClose: () => void; onSaved: (d: Dealer) => void }) {
  const [form, setForm] = useState(dealer ? formOf(dealer) : emptyDealer);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(path: string, method: "POST" | "PUT", json: unknown, done: string) {
    setErr(null); setMsg(null); setBusy(true);
    try {
      onSaved(await api<Dealer>(path, { method, json }));
      setMsg(done);
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={dealer ? dealer.name : "New dealer"} aside={<button className="text-teal-800 underline" onClick={onClose}>Close</button>}>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="dealer-form" onSubmit={(e) => { e.preventDefault(); void send(dealer ? `/trade/dealers/${dealer.id}` : "/trade/dealers", dealer ? "PUT" : "POST", form, "Saved."); }}>
        {FIELDS.map((f) => (
          <Field key={f.key} label={f.label}><input className={inputCls} maxLength={f.max} required={f.required} value={form[f.key]} onChange={(e) => setForm((x) => ({ ...x, [f.key]: e.target.value }))} /></Field>
        ))}
        <div className="flex items-end"><Button type="submit" kind="secondary" disabled={busy}>{dealer ? "Save changes" : "Add dealer"}</Button></div>
      </form>
      {err && <div className="mt-3"><ErrorBox error={err} /></div>}
      {msg && <p className="mt-3 text-sm text-emerald-700" role="status">{msg}</p>}
      {dealer && (
        <div className="mt-5 grid gap-5 border-t border-slate-100 pt-4 lg:grid-cols-2">
          <MarketPicker dealer={dealer} busy={busy} save={(market_ids) => send(`/trade/dealers/${dealer.id}/markets`, "PUT", { market_ids }, "Markets saved.")} />
          <PlaceForm dealer={dealer} onSaved={() => onSaved(dealer)} />
          <LoginForm dealer={dealer} busy={busy} save={(json) => send(`/trade/dealers/${dealer.id}/login`, "POST", json, "Login created.")} />
        </div>
      )}
    </Card>
  );
}

function MarketPicker({ dealer, busy, save }: { dealer: Dealer; busy: boolean; save: (ids: number[]) => Promise<boolean> }) {
  const { data, error } = useApi<MarketRow[]>("/field/markets");
  const dealers = useApi<Dealer[]>("/trade/dealers").data;
  const [ids, setIds] = useState(new Set(dealer.markets.map((m) => m.id)));
  const toggle = (id: number) => setIds((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  return (
    <section>
      <h3 className="text-sm font-semibold text-slate-900">Markets of this dealer</h3>
      {error ? <ErrorBox error={error} /> : !data ? <Loading what="Loading markets" /> : data.length === 0 ? (
        <p className="mt-1 text-sm text-slate-500">No markets yet. Add them on the Field page first.</p>
      ) : (
        <>
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto" data-testid="markets">
            {data.map((m) => {
              const other = m.dealer_id !== dealer.id && dealers?.find((d) => d.id === m.dealer_id);
              return (
                <li key={m.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ids.has(m.id)} onChange={() => toggle(m.id)} />{m.name}{other && <span className="text-xs text-amber-700">now with {other.name}</span>}</label></li>
              );
            })}
          </ul>
          <div className="mt-3"><Button kind="secondary" disabled={busy} onClick={() => void save([...ids])} testId="save-markets">Save markets</Button></div>
        </>
      )}
    </section>
  );
}

/** Where the business is, and if the dealer works with the company. The areas page needs both. */
function PlaceForm({ dealer, onSaved }: { dealer: Dealer; onSaved: () => void }) {
  const [spot, setSpot] = useState<Spot | null>(dealer.lon != null && dealer.lat != null ? { lon: dealer.lon, lat: dealer.lat, accuracy_m: null, location_source: "pin" } : null);
  const [active, setActive] = useState(dealer.active !== false);
  const [open, setOpen] = useState(!spot); // no place yet: the map is there at once
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setErr(null); setMsg(null);
    try {
      await api(`/trade/dealers/${dealer.id}/place`, { method: "PUT", json: { lon: spot?.lon ?? null, lat: spot?.lat ?? null, active } });
      setMsg("Saved."); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <section className="space-y-3" data-testid="dealer-place">
      <h3 className="text-sm font-semibold text-ink">Place and status</h3>
      <p className="text-sm text-ink-2">{spot ? `Registered at ${spot.lat.toFixed(5)}, ${spot.lon.toFixed(5)}.` : "The place of the business is not registered yet."} {!open && <button type="button" className="underline" onClick={() => setOpen(true)} data-testid="place-open">{spot ? "Change it" : "Set it"}</button>}</p>
      {open && <PlacePicker lang="en" spot={spot} onChange={setSpot} title="Where is the business?" help="Search the address, or tap the place on the map. You can drag the marker." />}
      <label className="flex min-h-10 items-center gap-3 text-sm text-ink"><input type="checkbox" className="h-5 w-5" checked={active} onChange={() => setActive(!active)} data-testid="dealer-active" />Works with the company</label>
      {err && <ErrorBox error={err} />}
      {msg && <p className="text-sm text-good-700" role="status">{msg}</p>}
      <Button kind="secondary" onClick={save} testId="place-save">Save place and status</Button>
    </section>
  );
}

function LoginForm({ dealer, busy, save }: { dealer: Dealer; busy: boolean; save: (json: { phone: string; password: string }) => Promise<boolean> }) {
  const [phone, setPhone] = useState(dealer.phone ?? "");
  const [made, setMade] = useState<{ phone: string; password: string } | null>(null);
  return (
    <section>
      <h3 className="text-sm font-semibold text-slate-900">Dealer login</h3>
      <p className="mt-1 text-sm text-slate-600">{dealer.logins.length ? `Signs in with ${dealer.logins.join(", ")}.` : "This dealer cannot sign in yet."}</p>
      {made ? <div className="mt-2"><Credentials phone={made.phone} password={made.password} onClose={() => setMade(null)} /></div> : (
        <form className="mt-2 flex flex-wrap items-end gap-2" data-testid="dealer-login" onSubmit={async (e) => {
          e.preventDefault();
          const login = { phone, password: newPassword() };
          if (await save(login)) setMade(login);
        }}>
          <Field label="Mobile number to sign in"><input className={inputCls} type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01712345678" /></Field>
          <Button type="submit" kind="secondary" disabled={busy}>Create login</Button>
        </form>
      )}
    </section>
  );
}
