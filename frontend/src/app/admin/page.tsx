"use client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { num, plural, stamp } from "@/lib/format";
import { newPassword } from "@/lib/password";
import { companyStatus, type CompanyRow } from "@/lib/admin";
import { Credentials } from "@/components/Credentials";
import { Icon } from "@/components/Icon";
import { StatusPill } from "@/components/kit/status-pill";
import { KpiTile } from "@/components/kit/kpi-tile";
import { Figure } from "@/components/kit/figure";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Table, inputCls } from "@/components/ui";

type Overview = { site_company?: string | null;  companies: CompanyRow[]; totals: { companies: number; users: number; admins: number; with_data: number; analysed: number } };

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

function CreateCompany({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(newPassword());
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ email: string; password: string } | null>(null);
  if (made) return <Credentials email={made.email} password={made.password} onClose={() => { setMade(null); onDone(); }} />;
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      data-testid="create-company"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        setBusy(true);
        try {
          await api("/admin/companies", { method: "POST", json: { name: name.trim(), slug: slug || slugify(name), user_email: email.trim(), user_password: password } });
          toast.success(`${name.trim()} created. Copy its first sign-in below.`); // never the password
          setMade({ email: email.trim().toLowerCase(), password });
          setName(""); setSlug(""); setEmail(""); setPassword(newPassword());
        } catch (x) {
          setErr((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Company name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} placeholder="e.g. Kohinoor Chemical" /></Field>
      <Field label="Short id" hint="Lower-case letters, digits and dashes. Made from the name if empty."><input className={inputCls} value={slug} onChange={(e) => setSlug(e.target.value)} placeholder={slugify(name) || "kohinoor-chemical"} pattern="[a-z0-9][a-z0-9\-]{1,63}" /></Field>
      <Field label="First user's email"><input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="name@company.com" /></Field>
      <Field label="First user's password" hint="At least 10 characters. A random one is filled in.">
        <span className="flex gap-2"><input className={`${inputCls} font-mono`} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} /><Button kind="secondary" onClick={() => setPassword(newPassword())}>New</Button></span>
      </Field>
      {err && <div className="sm:col-span-2"><ErrorBox error={err} /></div>}
      <div className="sm:col-span-2"><Button type="submit" disabled={busy} testId="create-company-submit"><Icon name="plus" className="h-4 w-4" /> {busy ? "Creating…" : "Create company"}</Button></div>
    </form>
  );
}

export default function AdminHome() {
  const { data, error, reload } = useApi<Overview>("/admin/overview");
  const [open, setOpen] = useState(false);
  return (
    <Page title="Companies" icon="building" intro="Create company accounts, give people access, and see whose data is in and analysed. Admins do not see a company's analysis pages; each company sees only its own." ready={!!data}>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiTile label="Companies" value={<Figure value={data.totals.companies} unit="count" />} />
          <KpiTile label="Company users" value={<Figure value={data.totals.users} unit="count" />} sub={plural(data.totals.admins, "administrator", "administrators")} />
          <KpiTile label="With data uploaded" value={<Figure value={data.totals.with_data} unit="count" />} />
          <KpiTile label="Fully analysed" value={<Figure value={data.totals.analysed} unit="count" />} />
        </div>
      )}
      {data && !data.site_company && <Card title="New company" aside={!open && <Button testId="open-create" onClick={() => setOpen(true)}><Icon name="plus" className="h-4 w-4" /> Add company</Button>}>
        {open ? <CreateCompany onDone={() => { setOpen(false); reload(); }} /> : <p className="text-sm text-ink-2">Each company gets its own private workspace and a first user who can upload data and run the analysis.</p>}
      </Card>}
      <Card title="All companies" aside="Shows who has sent data and run the analysis, never the business figures">
        {!data ? !error && <Loading what="Loading companies" /> : !data.companies.length ? (
          <Empty title="No companies yet" action={!open && !data.site_company && <Button kind="secondary" onClick={() => setOpen(true)}><Icon name="plus" className="h-4 w-4" /> Add the first company</Button>}>Each company gets its own private workspace and a first user.</Empty>
        ) : (
          <Table
            testId="companies"
            align={["left", "right", "left"]}
            head={["Company", "Users", "Last upload"]}
            rows={data.companies.map((c) => {
              const s = companyStatus(c);
              return [
                <div key="n"><Link href={`/admin/companies/${c.id}`} className="inline-flex min-h-11 items-center font-medium text-ink underline sm:min-h-0">{c.name}</Link><div className="font-mono text-xs text-ink-2">{c.slug}</div><div className="mt-1"><StatusPill status={s.status} label={s.label} /></div></div>,
                num(c.users),
                stamp(c.last_upload) || "–",
              ];
            })}
          />
        )}
      </Card>
    </Page>
  );
}
