"use client";
import { useRouter } from "next/navigation";
import { use, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { Role } from "@/lib/nav";
import { useApi } from "@/lib/useApi";
import { plural, stamp } from "@/lib/format";
import { newPassword } from "@/lib/password";
import { companyStatus, jobStatus, windowSentence, type CompanyRow } from "@/lib/admin";
import { Credentials } from "@/components/Credentials";
import { Icon } from "@/components/Icon";
import { StatusPill } from "@/components/kit/status-pill";
import { ConfirmDialog } from "@/components/kit/alert-dialog";
import { KpiTile } from "@/components/kit/kpi-tile";
import { Figure } from "@/components/kit/figure";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Table, inputCls } from "@/components/ui";

type CompanyRole = Exclude<Role, "admin">;
const ROLE_LABELS: Record<CompanyRole, string> = {
  company_user: "Company management",
  production: "Production staff",
  dealer: "Dealer",
  sr: "SR (salesman)",
  shop: "Shop owner",
};
type Detail = {
  company: CompanyRow;
  users: { id: string; email: string | null; phone: string | null; role: CompanyRole; salesman_id: number | null; dealer_id: number | null; created_at: string }[];
  salesmen: { id: number; ext_id: string; name: string; phone: string | null }[];
  dealers: { id: number; code: string; name: string; area: string | null; phone: string | null }[];
  uploads: { kind: string; filename: string; rows: number; status: string; created_at: string }[];
  engines: { engine: string; status: string; finished_at: string | null }[];
  window: { interval_days: number; last_update_at: string | null; next_update_at: string | null; open: boolean };
};
const ENGINE_LABEL: Record<string, string> = { "engine.forecast": "Demand forecast", "engine.hotspots": "Hotspots", "engine.distribution": "Distribution", "engine.targets": "Targets & salesmen", "engine.routes": "Route planner" };
const COMPANY_ROLES: CompanyRole[] = ["company_user", "production", "dealer", "sr"];

export default function CompanyAdmin({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { data, error, reload } = useApi<Detail>(`/admin/companies/${id}`);
  const [role, setRole] = useState<CompanyRole>("company_user");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [salesmanId, setSalesmanId] = useState("");
  const [dealerId, setDealerId] = useState("");
  const [password, setPassword] = useState(newPassword());
  const [cred, setCred] = useState<{ email?: string | null; phone?: string | null; password: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ kind: "reset" | "remove"; user: Detail["users"][number] } | { kind: "data" | "company" }>({ kind: "data" });
  const [asking, setAsking] = useState(false); // kept apart from `ask` so the dialog text stays put while it fades out
  const [gone, setGone] = useState<Set<string>>(new Set()); // removed users disappear at once, before the refresh returns
  const [days, setDays] = useState<number | null>(null);

  if (error) return <Page title="Company" back={{ href: "/admin", label: "All companies" }}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data) return <Page title="Company" ready={false} back={{ href: "/admin", label: "All companies" }}><Loading /></Page>;
  const c = data.company;
  const status = companyStatus(c);
  const salesmenById = new Map(data.salesmen.map((s) => [s.id, s]));
  const dealersById = new Map(data.dealers.map((d) => [d.id, d]));
  const act = async (f: () => Promise<unknown>) => {
    setErr(null);
    try { await f(); reload(); } catch (x) { setErr((x as Error).message); }
  };

  const who = (u: Detail["users"][number]) => u.email ?? u.phone ?? "this user";
  const dialogFor = (a: typeof ask) => {
    if (a.kind === "reset") {
      const u = a.user;
      return {
        title: `Reset the password for ${who(u)}?`,
        description: "A new random password is made and the old one stops working at once. You will see the new one once, to pass on.",
        confirmLabel: "Reset password",
        danger: false,
        onConfirm: () => act(async () => { const p = newPassword(); await api(`/admin/users/${u.id}/password`, { method: "POST", json: { password: p } }); setCred({ email: u.email, phone: u.phone, password: p }); toast.success(`Password reset for ${who(u)}. Copy the new one below.`); }),
      };
    }
    if (a.kind === "remove") {
      const u = a.user;
      return {
        title: `Remove ${who(u)}?`,
        consequences: ["This person can no longer sign in.", `${c.name}'s data is not touched.`],
        confirmLabel: "Remove user",
        onConfirm: () => act(async () => { await api(`/admin/users/${u.id}`, { method: "DELETE" }); setGone((g) => new Set(g).add(u.id)); toast.success(`${who(u)} removed`); }),
      };
    }
    const all = a.kind === "company";
    return {
      title: all ? `Delete ${c.name} and its users?` : `Delete all data of ${c.name}?`,
      description: "This cannot be undone.",
      consequences: [
        "All shops, products and sales history",
        "All uploaded files and their checks",
        "All analysis results: forecast, hotspots, distribution, targets, routes",
        ...(all ? [`All ${plural(data.users.length, "user", "users")} and the company itself`] : ["Kept: the company and its users"]),
      ],
      typed: { expected: c.name, label: `Type ${c.name} to confirm` },
      confirmLabel: all ? "Delete company and users" : "Delete all data",
      onConfirm: () => act(async () => {
        if (all) { await api(`/admin/companies/${id}`, { method: "DELETE" }); toast.success(`${c.name} deleted`); router.replace("/admin"); }
        else { await api(`/admin/companies/${id}/data`, { method: "DELETE" }); toast.success("All data deleted. The company and its users are kept."); }
      }),
    };
  };

  return (
    <Page title={c.name} intro={<>Short id <span className="font-mono">{c.slug}</span> · created {stamp(c.created_at)} · <StatusPill status={status.status} label={status.label} /></>} back={{ href: "/admin", label: "All companies" }} icon="building" ready>
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiTile label="Users" value={<Figure value={data.users.length} unit="count" />} sub="Each can sign in to this company only" />
        <KpiTile label="Last upload" value={c.last_upload ? stamp(c.last_upload) : "none"} sub={c.last_upload ? undefined : "Waiting for the company to upload"} />
        <KpiTile label="Last analysis" value={c.last_run ? stamp(c.last_run) : "never"} sub={`${c.engines_done} of 5 analyses done`} />
      </div>
      {err && <ErrorBox error={err} onRetry={reload} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Users" aside="Each role sees only its own part of this company">
          {cred && <div className="mb-3"><Credentials email={cred.email} phone={cred.phone} password={cred.password} onClose={() => setCred(null)} /></div>}
          <ul className="divide-y divide-hairline" data-testid="users">
            {data.users.filter((u) => !gone.has(u.id)).map((u) => {
              const linked = u.salesman_id ? salesmenById.get(u.salesman_id)?.name : u.dealer_id ? dealersById.get(u.dealer_id)?.name : null;
              return (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <div className="font-medium">{u.email ?? u.phone}{u.email && u.phone ? <span className="ml-2 font-mono text-xs text-ink-3">{u.phone}</span> : null}</div>
                    <div className="text-xs text-ink-2">{ROLE_LABELS[u.role] ?? u.role}{linked ? ` · ${linked}` : ""} · added {stamp(u.created_at)}</div>
                  </div>
                  <div className="flex gap-2">
                    <Button kind="secondary" onClick={() => { setAsk({ kind: "reset", user: u }); setAsking(true); }}><Icon name="key" className="h-4 w-4" /> Reset password</Button>
                    <Button kind="secondary" onClick={() => { setAsk({ kind: "remove", user: u }); setAsking(true); }}><Icon name="trash" className="h-4 w-4" /> Remove</Button>
                  </div>
                </li>
              );
            })}
            {!data.users.filter((u) => !gone.has(u.id)).length && <li className="py-2 text-sm text-ink-3">No users. Add one below.</li>}
          </ul>
          <form
            className="mt-4 grid gap-2 border-t border-hairline pt-4 sm:grid-cols-2"
            data-testid="add-user"
            onSubmit={(e) => {
              e.preventDefault();
              act(async () => {
                const body = {
                  role,
                  email: email.trim() || null,
                  phone: phone.trim() || null,
                  password,
                  salesman_id: role === "sr" && salesmanId ? Number(salesmanId) : null,
                  dealer_id: role === "dealer" && dealerId ? Number(dealerId) : null,
                };
                await api(`/admin/companies/${id}/users`, { method: "POST", json: body });
                toast.success("User added. Copy the sign-in below."); // never the password
                setCred({ email: body.email?.toLowerCase() ?? null, phone: body.phone, password });
                setEmail(""); setPhone(""); setSalesmanId(""); setDealerId(""); setPassword(newPassword());
              });
            }}
          >
            <Field label="Role">
              <select className={inputCls} value={role} onChange={(e) => { setRole(e.target.value as CompanyRole); setSalesmanId(""); setDealerId(""); }} data-testid="user-role">
                {COMPANY_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
              </select>
            </Field>
            <Field label="Password"><input className={`${inputCls} font-mono`} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} /></Field>
            <Field label="New user's email"><input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required={!phone.trim()} placeholder={role === "sr" || role === "dealer" ? "Optional if mobile given" : "name@company.com"} /></Field>
            <Field label="Mobile number"><input className={inputCls} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required={!email.trim()} placeholder="01712345678" /></Field>
            {role === "sr" && (
              <div className="sm:col-span-2">
                <Field label="Salesman">
                  {data.salesmen.length ? (
                    <select className={inputCls} value={salesmanId} onChange={(e) => setSalesmanId(e.target.value)} required data-testid="user-salesman">
                      <option value="">Choose a salesman…</option>
                      {data.salesmen.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.ext_id}){s.phone ? ` · ${s.phone}` : ""}</option>)}
                    </select>
                  ) : <p className="text-xs text-amber-700">No salesmen uploaded for this company yet.</p>}
                </Field>
              </div>
            )}
            {role === "dealer" && (
              <div className="sm:col-span-2">
                <Field label="Dealer">
                  {data.dealers.length ? (
                    <select className={inputCls} value={dealerId} onChange={(e) => setDealerId(e.target.value)} required data-testid="user-dealer">
                      <option value="">Choose a dealer…</option>
                      {data.dealers.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.code}){d.area ? ` · ${d.area}` : ""}</option>)}
                    </select>
                  ) : <p className="text-xs text-amber-700">No dealers added for this company yet.</p>}
                </Field>
              </div>
            )}
            <div className="sm:col-span-2">
              <Button kind="secondary" type="submit" disabled={(role === "sr" && !salesmanId) || (role === "dealer" && !dealerId)}><Icon name="plus" className="h-4 w-4" /> Add user</Button>
            </div>
          </form>
        </Card>
        <Card title="Analyses">
          <Table head={["Analysis", "Status", "Finished"]} rows={Object.keys(ENGINE_LABEL).map((k) => {
            const r = data.engines.find((x) => x.engine === k);
            const s = jobStatus(r?.status);
            return [ENGINE_LABEL[k], <StatusPill key="s" status={s.status} label={s.label} />, stamp(r?.finished_at) || "–"];
          })} />
          <p className="mt-2 text-xs text-ink-3">The company runs the analysis itself after uploading, from its dashboard.</p>
        </Card>
      </div>
      <Card title="Data update window" aside="How often this company may send new data">
        <p className="text-[15px] text-ink" data-testid="window">
          <b>{windowSentence(data.window, new Date())}</b>{" "}
          {data.window.interval_days ? `One update every ${plural(data.window.interval_days, "day", "days")}.` : "No limit on updates."} {data.window.last_update_at ? `Last update ${stamp(data.window.last_update_at)}.` : "No update sent yet."}
          {!data.window.open && data.window.next_update_at ? ` Opens ${stamp(data.window.next_update_at)}.` : ""}
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => { e.preventDefault(); act(async () => { await api(`/admin/companies/${id}/update-window`, { method: "PUT", json: { interval_days: days ?? data.window.interval_days } }); toast.success("Update interval saved."); }); }}
        >
          <Field label="Days between updates (0 = no limit)"><input className={`${inputCls} w-32`} type="number" min={0} max={90} value={days ?? data.window.interval_days} onChange={(e) => setDays(Number(e.target.value))} required /></Field>
          <Button type="submit" testId="save-window">Save interval</Button>
          {!data.window.open && <Button kind="secondary" onClick={() => act(async () => { await api(`/admin/companies/${id}/update-window`, { method: "PUT", json: { interval_days: data.window.interval_days, reopen: true } }); toast.success("Update window opened."); })}>Allow an update now</Button>}
        </form>
      </Card>
      <Card title="Uploads">
        {data.uploads.length ? <Table head={["When", "File", "Type", "Status"]} rows={data.uploads.map((u) => { const s = jobStatus(u.status); return [stamp(u.created_at), u.filename, u.kind, <StatusPill key="s" status={s.status} label={s.label} />]; })} /> : <Empty title="Nothing uploaded yet">The company uploads its data from its own dashboard.</Empty>}
      </Card>
      <Card title="Danger zone">
        <p className="max-w-[65ch] text-[15px] text-ink">Neither action can be undone. You will see exactly what is deleted and type the company name before anything happens.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button kind="danger" testId="delete-data" onClick={() => { setAsk({ kind: "data" }); setAsking(true); }}><Icon name="trash" className="h-4 w-4" /> Delete all data</Button>
          <Button kind="danger" testId="delete-company" onClick={() => { setAsk({ kind: "company" }); setAsking(true); }}><Icon name="trash" className="h-4 w-4" /> Delete company and users</Button>
        </div>
      </Card>
      <ConfirmDialog open={asking} onOpenChange={setAsking} {...dialogFor(ask)} />
    </Page>
  );
}
