"use client";
import { useRouter } from "next/navigation";
import { use, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { num, stamp } from "@/lib/format";
import { newPassword } from "@/lib/password";
import { statusOf, type CompanyRow } from "@/lib/admin";
import { Credentials } from "@/components/Credentials";
import { Icon } from "@/components/Icon";
import { Button, Card, ErrorBox, Field, Loading, Page, Stat, Table, inputCls } from "@/components/ui";

type Detail = {
  company: CompanyRow;
  users: { id: string; email: string; role: string; created_at: string }[];
  uploads: { kind: string; filename: string; rows: number; status: string; created_at: string }[];
  engines: { engine: string; status: string; finished_at: string | null }[];
  window: { interval_days: number; last_update_at: string | null; next_update_at: string | null; open: boolean };
};
const ENGINE_LABEL: Record<string, string> = { "engine.forecast": "Demand forecast", "engine.hotspots": "Hotspots", "engine.distribution": "Distribution", "engine.targets": "Targets & salesmen", "engine.routes": "Route planner" };

export default function CompanyAdmin({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { data, error, reload } = useApi<Detail>(`/admin/companies/${id}`);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(newPassword());
  const [cred, setCred] = useState<{ email: string; password: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set()); // removed users disappear at once, before the refresh returns
  const [days, setDays] = useState<number | null>(null);

  if (error) return <Page title="Company" back={{ href: "/admin", label: "All companies" }}><ErrorBox error={error} /></Page>;
  if (!data) return <Page title="Company" ready={false} back={{ href: "/admin", label: "All companies" }}><Loading /></Page>;
  const c = data.company;
  const [label, cls] = statusOf(c);
  const act = async (f: () => Promise<unknown>) => {
    setErr(null);
    try { await f(); reload(); } catch (x) { setErr((x as Error).message); }
  };

  return (
    <Page title={c.name} intro={<>Short id <span className="font-mono">{c.slug}</span> · created {stamp(c.created_at)} · <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span></>} back={{ href: "/admin", label: "All companies" }} icon="building" ready>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Shops" value={num(c.shops)} />
        <Stat label="Products" value={num(c.products)} />
        <Stat label="Sales history" value={c.sales_weeks ? `${c.sales_weeks} weeks` : "none"} sub={c.sales_rows ? `${num(c.sales_rows)} rows` : "Waiting for the company to upload"} />
        <Stat label="Last analysis" value={c.last_run ? stamp(c.last_run) : "never"} sub={`${c.engines_done} of 5 analyses done`} />
      </div>
      {err && <ErrorBox error={err} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Users" aside="Company users sign in and see only this company">
          {cred && <div className="mb-3"><Credentials email={cred.email} password={cred.password} onClose={() => setCred(null)} /></div>}
          <ul className="divide-y divide-slate-100" data-testid="users">
            {data.users.filter((u) => !gone.has(u.id)).map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div><div className="font-medium">{u.email}</div><div className="text-xs text-slate-500">Company user · added {stamp(u.created_at)}</div></div>
                <div className="flex gap-2">
                  <Button kind="secondary" onClick={() => act(async () => { const p = newPassword(); await api(`/admin/users/${u.id}/password`, { method: "POST", json: { password: p } }); setCred({ email: u.email, password: p }); })}><Icon name="key" className="h-4 w-4" /> Reset password</Button>
                  <Button kind="secondary" onClick={() => act(async () => { await api(`/admin/users/${u.id}`, { method: "DELETE" }); setGone((g) => new Set(g).add(u.id)); })}><Icon name="trash" className="h-4 w-4" /> Remove</Button>
                </div>
              </li>
            ))}
            {!data.users.filter((u) => !gone.has(u.id)).length && <li className="py-2 text-sm text-slate-500">No users. Add one below.</li>}
          </ul>
          <form
            className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            data-testid="add-user"
            onSubmit={(e) => {
              e.preventDefault();
              act(async () => {
                await api(`/admin/companies/${id}/users`, { method: "POST", json: { email: email.trim(), password } });
                setCred({ email: email.trim().toLowerCase(), password });
                setEmail(""); setPassword(newPassword());
              });
            }}
          >
            <Field label="New user's email"><input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
            <Field label="Password"><input className={`${inputCls} font-mono`} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} /></Field>
            <Button type="submit"><Icon name="plus" className="h-4 w-4" /> Add user</Button>
          </form>
        </Card>
        <Card title="Analyses">
          <Table head={["Analysis", "Status", "Finished"]} rows={Object.keys(ENGINE_LABEL).map((k) => {
            const r = data.engines.find((x) => x.engine === k);
            return [ENGINE_LABEL[k], r ? r.status : "not run", stamp(r?.finished_at) || "–"];
          })} />
          <p className="mt-2 text-xs text-slate-500">The company runs the analysis itself after uploading, from its dashboard.</p>
        </Card>
      </div>
      <Card title="Data update window" aside="How often this company may send new data">
        <p className="text-sm text-slate-700" data-testid="window">
          One update every <b>{data.window.interval_days} days</b>. {data.window.last_update_at ? <>Last update {stamp(data.window.last_update_at)}; </> : <>No update sent yet; </>}
          {data.window.open ? <b className="text-emerald-700">the company can update now.</b> : <>next update allowed after <b>{stamp(data.window.next_update_at)}</b>.</>}
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => { e.preventDefault(); act(() => api(`/admin/companies/${id}/update-window`, { method: "PUT", json: { interval_days: days ?? data.window.interval_days } })); }}
        >
          <Field label="Days between updates"><input className={`${inputCls} w-32`} type="number" min={1} max={90} value={days ?? data.window.interval_days} onChange={(e) => setDays(Number(e.target.value))} required /></Field>
          <Button type="submit" testId="save-window">Save interval</Button>
          {!data.window.open && <Button kind="secondary" onClick={() => act(() => api(`/admin/companies/${id}/update-window`, { method: "PUT", json: { interval_days: data.window.interval_days, reopen: true } }))}>Allow an update now</Button>}
        </form>
      </Card>
      <Card title="Uploads">
        {data.uploads.length ? <Table head={["When", "File", "Type", "Rows", "Status"]} rows={data.uploads.map((u) => [stamp(u.created_at), u.filename, u.kind, num(u.rows), u.status])} /> : <p className="text-sm text-slate-500">Nothing uploaded yet.</p>}
      </Card>
      <Card title="Danger zone">
        <p className="text-sm text-slate-700"><b>Delete all data</b> removes shops, products, sales, uploads and results, and keeps the company and its users. <b>Delete company</b> also removes its users and the company itself. Neither can be undone. Type the short id to unlock them.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className={`${inputCls} w-56`} placeholder={`Type ${c.slug}`} value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Type the short id to confirm" />
          <Button kind="danger" disabled={confirm !== c.slug} onClick={() => act(async () => { await api(`/admin/companies/${id}/data`, { method: "DELETE" }); setConfirm(""); setMsg("All data deleted."); })}><Icon name="trash" className="h-4 w-4" /> Delete all data</Button>
          <Button kind="danger" testId="delete-company" disabled={confirm !== c.slug} onClick={() => act(async () => { await api(`/admin/companies/${id}`, { method: "DELETE" }); router.replace("/admin"); })}><Icon name="trash" className="h-4 w-4" /> Delete company and users</Button>
          {msg && <span className="text-sm text-slate-700">{msg}</span>}
        </div>
      </Card>
    </Page>
  );
}
