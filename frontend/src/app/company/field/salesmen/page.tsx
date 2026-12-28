"use client";
import Link from "next/link";
import { useState } from "react";
import { RemovePerson } from "@/components/RemovePerson";
import { useSession } from "@/components/Shell";
import { StatusPill } from "@/components/kit/status-pill";
import { TagBadge } from "@/components/Tag";
import { Button, Card, Empty, ErrorBox, Field, Loading, Notice, Page, Select, Table, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { longDate } from "@/lib/format";
import { searchSalesmen } from "@/lib/search";
import { useApi } from "@/lib/useApi";

type Salesman = { id: number; ext_id: string; name: string | null; phone: string | null; dealer_id: number | null; has_login: boolean; source_tag: string };
type Assignment = { salesman_id: number; salesman: string; market_id: number; market: string; day: string };
type MarketRow = { id: number; name: string };
type DealerRow = { id: number; name: string };
const SHOWN = 20; // rows on the page at once; the search finds the rest

function useAct(reload: () => void) {
  const [msg, setMsg] = useState<string | null>(null);
  return {
    msg,
    run: async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        setMsg(null);
        reload();
      } catch (e) {
        setMsg((e as Error).message);
      }
    },
  };
}

function Assignments({ men, readOnly }: { men: Salesman[]; readOnly: boolean }) {
  const [day, setDay] = useState(() => new Date().toLocaleDateString("en-CA"));
  const markets = useApi<MarketRow[]>("/field/markets");
  const list = useApi<Assignment[]>(`/field/assignments?day=${day}`);
  const [sr, setSr] = useState(0);
  const [mk, setMk] = useState(0);
  const { msg, run } = useAct(list.reload);
  const srId = sr || men[0]?.id, mkId = mk || markets.data?.[0]?.id;
  return (
    <Card title="Who works where on a day" aside="Only for salesmen without a dealer. A dealer plans the days of the dealer's own salesmen.">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Day" hint={day ? longDate(day) : undefined}><input className={inputCls} type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} data-testid="assign-day" /></Field>
        <Select label="Salesman" value={srId ?? 0} onChange={setSr} options={men.map((m) => ({ value: m.id, label: m.name ?? m.ext_id }))} disabled={readOnly || !men.length} />
        <Select label="Market" value={mkId ?? 0} onChange={setMk} options={(markets.data ?? []).map((m) => ({ value: m.id, label: m.name }))} disabled={readOnly || !markets.data?.length} />
        <div className="flex items-end">
          <Button kind="secondary" disabled={readOnly || !srId || !mkId} onClick={() => run(() => api("/field/assignments", { method: "PUT", json: { salesman_id: srId, day, market_id: mkId } }))}>Assign</Button>
        </div>
      </div>
      {msg && <div className="mt-3"><ErrorBox error={msg} /></div>}
      {list.error && <div className="mt-3"><ErrorBox error={list.error} onRetry={list.reload} /></div>}
      {!list.data && list.loading && <div className="mt-3"><Loading what="Loading assignments" /></div>}
      {list.data && list.data.length === 0 && <p className="mt-3 text-sm text-slate-600">Nobody is assigned on {day} yet.</p>}
      {list.data && list.data.length > 0 && <div className="mt-3"><Table head={["Salesman", "Market"]} rows={list.data.map((a) => [a.salesman, a.market])} testId="assignments" /></div>}
    </Card>
  );
}

function Row({ m, dealers, readOnly, reload }: { m: Salesman; dealers: DealerRow[]; readOnly: boolean; reload: () => void }) {
  const [phone, setPhone] = useState(m.phone ?? "");
  const [pw, setPw] = useState("");
  const { msg, run } = useAct(reload);
  const saveNumber = () => api(`/field/salesmen/${m.id}`, { method: "PUT", json: { phone: phone.trim() || null } });
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{m.name ?? m.ext_id}</span><span className="text-slate-500">{m.ext_id}</span>
        <TagBadge tag={m.source_tag} source="Entered by your team" />
        {m.has_login && <StatusPill status="good" label="Has login" />}
        {!readOnly && <span className="ml-auto"><RemovePerson kind="salesman" id={m.id} name={m.name ?? m.ext_id} onRemoved={reload} /></span>}
      </div>
      {!readOnly && (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto]">
          <input className={inputCls} placeholder="Mobile, e.g. 01712345678" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Mobile number" />
          <Button kind="secondary" onClick={() => run(saveNumber)}>Save number</Button>
          {!m.has_login && <input className={inputCls} type="password" placeholder="Password for sign-in (10+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Password" />}
          {!m.has_login && <Button kind="secondary" disabled={!phone.trim() || !pw} onClick={() => run(async () => { if (phone.trim() !== m.phone) await saveNumber(); await api(`/field/salesmen/${m.id}/login`, { method: "POST", json: { password: pw } }); setPw(""); })}>Create login</Button>}
        </div>
      )}
      <Select label="Dealer who plans the days" value={m.dealer_id ?? 0} disabled={readOnly} testId={`dealer-of-${m.id}`}
        onChange={(d) => run(() => api(`/field/salesmen/${m.id}`, { method: "PUT", json: { dealer_id: d || null } }))}
        options={[{ value: 0, label: "No dealer: the company assigns the market" }, ...dealers.map((d) => ({ value: d.id, label: d.name }))]} />
      {!readOnly && !m.has_login && <p className="text-xs text-slate-500">To let this salesman sign in: type the mobile number and a password, then Create login.</p>}
      {msg && <ErrorBox error={msg} />}
    </div>
  );
}

function AddSalesman({ onAdded }: { onAdded: (extId: string) => void }) {
  const [f, setF] = useState({ ext_id: "", name: "", phone: "" });
  const { msg, run } = useAct(() => onAdded(f.ext_id.trim()));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card title="Add a salesman">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Salesman ID"><input className={inputCls} value={f.ext_id} onChange={set("ext_id")} data-testid="sr-id" /></Field>
        <Field label="Name"><input className={inputCls} value={f.name} onChange={set("name")} /></Field>
        <Field label="Mobile (a contact; sign-in uses it)"><input className={inputCls} value={f.phone} onChange={set("phone")} /></Field>
        <div className="flex items-end">
          <Button disabled={!f.ext_id.trim() || !f.name.trim()} onClick={() => run(async () => { await api("/field/salesmen", { method: "POST", json: { ext_id: f.ext_id, name: f.name, phone: f.phone.trim() || null } }); setF({ ext_id: "", name: "", phone: "" }); })}>Add</Button>
        </div>
      </div>
      {msg && <div className="mt-3"><ErrorBox error={msg} /></div>}
    </Card>
  );
}

export default function CompanyFieldSalesmenPage() {
  const { readOnly } = useSession();
  const { data, error, loading, reload } = useApi<Salesman[]>("/field/salesmen");
  const dealers = useApi<DealerRow[]>("/trade/dealers");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const found = searchSalesmen(data ?? [], q);
  return (
    <Page title="Salesmen" icon="info" intro="Mobile numbers, sign-in for the SR app, and which market each SR works on a day. A mobile number is only a contact; the app never tracks it.">
      {readOnly && <Notice>The demo company is read-only: you can look, not change.</Notice>}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {dealers.error && <ErrorBox error={dealers.error} onRetry={dealers.reload} />}
      {!data && loading && <Loading what="Loading salesmen" />}
      {data && (
        <Card>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 grow"><Field label="Search"><input type="search" className={inputCls} placeholder="Name, salesman ID or mobile" value={q} onChange={(e) => setQ(e.target.value)} data-testid="sr-search" /></Field></div>
            {!readOnly && <Button kind={adding ? "secondary" : "primary"} onClick={() => setAdding(!adding)} testId="add-salesman">{adding ? "Close" : "Add salesman"}</Button>}
          </div>
          <p className="mt-2 text-xs text-slate-500">Many salesmen at once? Upload a CSV or Excel file of the type <b>salesmen</b> on the <Link href="/company/upload" className="text-teal-800 underline">Data page</Link>. Both ways fill this one list.</p>
        </Card>
      )}
      {adding && <AddSalesman onAdded={(id) => { reload(); setAdding(false); setQ(id); }} />}
      {data && found.length === 0 && <Empty title={data.length ? "No salesman found" : "No salesmen yet"}>{data.length ? "Try another name, ID or mobile number." : "Add your first salesman, or upload a list."}</Empty>}
      {found.length > 0 && (
        <div className="space-y-2" data-testid="salesmen">
          <p className="text-sm text-slate-600">{found.length === data?.length ? `${found.length} salesmen` : `${found.length} of ${data?.length} salesmen`}{found.length > SHOWN && `. The first ${SHOWN} are shown; search to find the others.`}</p>
          {found.slice(0, SHOWN).map((m) => <Row key={m.id + (m.phone ?? "")} m={m} dealers={dealers.data ?? []} readOnly={readOnly} reload={reload} />)}
        </div>
      )}
      {data && <Assignments men={data.filter((m) => !m.dealer_id)} readOnly={readOnly} />}
    </Page>
  );
}
