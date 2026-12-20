"use client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { num, stamp } from "@/lib/format";
import { newPassword } from "@/lib/password";
import { companyStatus, type CompanyRow } from "@/lib/admin";
import { Credentials } from "@/components/Credentials";
import { Icon } from "@/components/Icon";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Stat, Table, inputCls } from "@/components/ui";

type Overview = { companies: CompanyRow[]; totals: { companies: number; users: number; admins: number; with_data: number; analysed: number } };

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
    <Page title="Companies" intro="Create company accounts, give people access, and see whose data is in and analysed. Admins do not see a company's analysis pages; each company sees only its own." ready={!!data}>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Companies" value={num(data.totals.companies)} />
          <Stat label="Company users" value={num(data.totals.users)} sub={`${data.totals.admins} administrator${data.totals.admins === 1 ? "" : "s"}`} />
          <Stat label="With data uploaded" value={num(data.totals.with_data)} />
          <Stat label="Fully analysed" value={num(data.totals.analysed)} />
        </div>
      )}
      <Card title="New company" aside={!open && <Button testId="open-create" onClick={() => setOpen(true)}><Icon name="plus" className="h-4 w-4" /> Create company</Button>}>
        {open ? <CreateCompany onDone={() => { setOpen(false); reload(); }} /> : <p className="text-sm text-slate-600">Each company gets its own private workspace and a first user who can upload data and run the analysis.</p>}
      </Card>
      <Card title="All companies" aside="Shows who has sent data and run the analysis, never the business figures">
        {!data ? <Loading what="Loading companies" /> : !data.companies.length ? (
          <Empty title="No companies yet" action={!open && <Button onClick={() => setOpen(true)}><Icon name="plus" className="h-4 w-4" /> Create the first company</Button>}>Each company gets its own private workspace and a first user.</Empty>
        ) : (
          <Table
            testId="companies"
            caption="Companies"
            align={["left", "right", "left", "left", "right"]}
            head={["Company", "Users", "Last upload", "Status", ""]}
            rows={data.companies.map((c) => {
              const s = companyStatus(c);
              return [
                <div key="n"><Link href={`/admin/companies/${c.id}`} className="inline-flex min-h-11 items-center font-medium text-brand-700 hover:underline sm:min-h-0">{c.name}</Link><div className="text-xs text-slate-600">{c.slug}</div></div>,
                num(c.users),
                stamp(c.last_upload) || "–",
                <StatusPill key="s" status={s.status} label={s.label} />,
                <Link key="m" href={`/admin/companies/${c.id}`} className="inline-flex min-h-11 items-center text-brand-700 hover:underline sm:min-h-0">Manage <Icon name="arrow" className="h-4 w-4" /></Link>,
              ];
            })}
          />
        )}
      </Card>
    </Page>
  );
}
