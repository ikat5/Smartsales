"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { bdt, num, stamp } from "@/lib/format";
import { OPTION_LABEL } from "@/lib/format";
import { useSession } from "@/components/Shell";
import { Num, TagBadge } from "@/components/Tag";
import { Button, Card, DASH, ErrorBox, Field, Loading, Page, Table, inputCls } from "@/components/ui";

type Profile = {
  factory_city: string | null;
  monthly_budget_bdt: number | null;
  capex_budget_bdt: number | null;
  financing_option: string | null;
  current_distribution: string | null;
  current_salesmen: number | null;
};
type Product = { id: number; sku: string; name: string; category: string | null; pack_type: string | null; mrp: number | null; ptr: number | null; source_tag: string };
type Engines = Record<string, { finished_at: string; seconds: number; tag: string; blocked: string | null } | null>;

const CITIES = ["Dhaka", "Gazipur", "Narayanganj", "Chattogram", "Sylhet"];
const FINANCE: Record<string, string> = { own_cash: "Own cash", sme_loan: "SME loan", bb_refinance: "Bangladesh Bank refinance scheme" };
const CATEGORIES = ["lotion_cold_cream", "face_wash_sunscreen", "powder", "hair_care", "sachet_soap", "default"];

function ProfileForm() {
  const { company, readOnly, reloadCompany } = useSession();
  const [p, setP] = useState<Profile | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (company) setP(company.profile as unknown as Profile);
  }, [company]);
  if (!company || !p) return <Loading what="Loading company" />;
  const set = (k: keyof Profile, v: string) =>
    setP({ ...p, [k]: v === "" ? null : ["monthly_budget_bdt", "capex_budget_bdt", "current_salesmen"].includes(k) ? Number(v) : v });
  const tag = company.source_tag;
  return (
    <Card title="Company profile" aside={<>Used by the distribution and targets pages <TagBadge tag={tag} source="Entered by your team" /></>}>
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg(null);
          try {
            await api("/company/profile", { method: "PUT", json: p });
            reloadCompany();
            setMsg("Saved. Run the engines again on the Data upload page to use the new profile.");
          } catch (err) {
            setMsg((err as Error).message);
          }
        }}
      >
        <Field label="Factory city" hint="Line-haul distance to each Sylhet zone">
          <select className={inputCls} disabled={readOnly} value={p.factory_city ?? ""} onChange={(e) => set("factory_city", e.target.value)}>
            <option value="">Not set (Dhaka assumed)</option>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Monthly distribution budget (BDT)" hint="Leave empty for no limit">
          <input className={inputCls} disabled={readOnly} type="number" min={0} value={p.monthly_budget_bdt ?? ""} onChange={(e) => set("monthly_budget_bdt", e.target.value)} />
        </Field>
        <Field label="Capex budget (BDT)" hint="Money available to buy or build; empty = no limit">
          <input className={inputCls} disabled={readOnly} type="number" min={0} value={p.capex_budget_bdt ?? ""} onChange={(e) => set("capex_budget_bdt", e.target.value)} />
        </Field>
        <Field label="Financing">
          <select className={inputCls} disabled={readOnly} value={p.financing_option ?? ""} onChange={(e) => set("financing_option", e.target.value)}>
            <option value="">Not set (SME loan assumed)</option>
            {Object.entries(FINANCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="How you distribute today" hint="Savings are measured against this">
          <select className={inputCls} disabled={readOnly} value={p.current_distribution ?? ""} onChange={(e) => set("current_distribution", e.target.value)}>
            <option value="">Not set (compare with direct)</option>
            {Object.entries(OPTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Salesmen today">
          <input className={inputCls} disabled={readOnly} type="number" min={0} value={p.current_salesmen ?? ""} onChange={(e) => set("current_salesmen", e.target.value)} />
        </Field>
        <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-3">
          <Button type="submit" disabled={readOnly}>Save profile</Button>
          {msg && <span className="text-xs text-slate-700">{msg}</span>}
        </div>
      </form>
    </Card>
  );
}

function Products() {
  const { readOnly } = useSession();
  const { data, error, reload } = useApi<Product[]>("/products");
  const [f, setF] = useState({ sku: "", name: "", category: "default", pack_type: "", mrp: "", ptr: "" });
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading what="Loading products" />;
  return (
    <Card title={`Products (${data.length})`} aside="MRP = maximum retail price; PTR = price to retailer">
      <Table
        testId="products-table"
        head={["SKU", "Name", "Category", "Pack", "MRP", "PTR", ""]}
        rows={data.map((p) => [
          <span key="s" className="font-mono text-xs">{p.sku}</span>,
          p.name,
          p.category ?? "–",
          p.pack_type ?? "–",
          <Num key="m" tag={p.source_tag} source="Product list">{bdt(p.mrp)}</Num>,
          <Num key="p" tag={p.source_tag} source="Product list">{bdt(p.ptr)}</Num>,
          readOnly ? null : (
            <button
              key="d"
              className="text-xs text-rose-700 hover:underline"
              onClick={async () => {
                await api(`/products/${p.id}`, { method: "DELETE" }).catch((e) => setMsg(e.message));
                reload();
              }}
            >
              Delete
            </button>
          ),
        ])}
      />
      {!readOnly && (
        <form
          className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-7"
          onSubmit={async (e) => {
            e.preventDefault();
            setMsg(null);
            try {
              await api("/products", {
                method: "POST",
                json: { ...f, pack_type: f.pack_type || null, mrp: f.mrp ? Number(f.mrp) : null, ptr: f.ptr ? Number(f.ptr) : null },
              });
              setF({ sku: "", name: "", category: "default", pack_type: "", mrp: "", ptr: "" });
              reload();
            } catch (err) {
              setMsg((err as Error).message);
            }
          }}
        >
          <input className={inputCls} placeholder="SKU" required value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} />
          <input className={`${inputCls} lg:col-span-2`} placeholder="Name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <select className={inputCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="Category">
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <input className={inputCls} placeholder="MRP" type="number" min={0} value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} />
          <input className={inputCls} placeholder="PTR" type="number" min={0} value={f.ptr} onChange={(e) => setF({ ...f, ptr: e.target.value })} />
          <Button type="submit">Add product</Button>
        </form>
      )}
      {msg && <p className="mt-2 text-xs text-rose-700">{msg}</p>}
    </Card>
  );
}

function EngineStatus() {
  const { data } = useApi<Engines>("/engines");
  if (!data) return null;
  return (
    <Card title="Engine results" aside={<Link className="underline" href="/upload">Rerun on the Data upload page</Link>}>
      <ul className="grid gap-2 text-sm sm:grid-cols-5">
        {Object.entries(data).map(([k, v]) => (
          <li key={k} className="rounded-lg bg-slate-50 p-2">
            <div className="font-medium capitalize">{k}</div>
            {v ? (
              <div className="text-xs text-slate-600">
                {v.blocked ? <span className="text-rose-700">{v.blocked}</span> : <>Ready · {stamp(v.finished_at)} · {num(v.seconds, 1)} s</>}
              </div>
            ) : (
              <div className="text-xs text-amber-700">Not run yet</div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function SetupPage() {
  const { company } = useSession();
  return (
    <Page title="Company & products" back={DASH} icon="building" intro="Your company profile and the products you sell. The distribution and targets results use the profile; every page uses the product list. Products also come in with products.csv on the Upload page." ready={!!company}>
      <ProfileForm />
      <Products />
      <EngineStatus />
    </Page>
  );
}
