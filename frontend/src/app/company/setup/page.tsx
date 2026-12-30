"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { explainError, setupSteps } from "@/lib/upload";
import { bdt, num, stamp } from "@/lib/format";
import { OPTION_LABEL } from "@/lib/format";
import { useSession } from "@/components/Shell";
import { Num, TagBadge } from "@/components/Tag";
import { Button, Card, DASH, ErrorBox, Field, Loading, Page, Table, inputCls } from "@/components/ui";
import { Stepper } from "@/components/kit/stepper";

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

/** A number field with its unit inside it, so nobody has to guess BDT or people. */
function Unit({ unit, children }: { unit: string; children: React.ReactNode }) {
  return <div className="relative">{children}<span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-600">{unit}</span></div>;
}
const withUnit = `${inputCls} pr-16`;

function ProfileForm() {
  const { company, readOnly, reloadCompany } = useSession();
  const [p, setP] = useState<Profile | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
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
        className="max-w-xl space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg(null);
          setErr(null);
          try {
            await api("/company/profile", { method: "PUT", json: p });
            reloadCompany();
            setMsg("Saved. Run the analysis again on the Upload data page to use the new profile.");
            toast.success("Company profile saved");
          } catch (e) {
            setErr(explainError((e as Error).message));
          }
        }}
      >
        <Field label="Factory city" hint="Line-haul distance to each Sylhet zone">
          <select className={inputCls} disabled={readOnly} value={p.factory_city ?? ""} onChange={(e) => set("factory_city", e.target.value)}>
            <option value="">Not set (Dhaka assumed)</option>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Monthly distribution budget" hint="Leave empty for no limit. Example: 250000">
          <Unit unit="BDT"><input className={withUnit} disabled={readOnly} type="number" inputMode="numeric" min={0} value={p.monthly_budget_bdt ?? ""} onChange={(e) => set("monthly_budget_bdt", e.target.value)} /></Unit>
        </Field>
        <Field label="Capex budget" hint="Money available to buy or build. Leave empty for no limit. Example: 1500000">
          <Unit unit="BDT"><input className={withUnit} disabled={readOnly} type="number" inputMode="numeric" min={0} value={p.capex_budget_bdt ?? ""} onChange={(e) => set("capex_budget_bdt", e.target.value)} /></Unit>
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
        <Field label="Salesmen today" hint="Example: 12">
          <Unit unit="people"><input className={withUnit} disabled={readOnly} type="number" inputMode="numeric" min={0} value={p.current_salesmen ?? ""} onChange={(e) => set("current_salesmen", e.target.value)} /></Unit>
        </Field>
        <div className="space-y-2">
          <Button type="submit" size="lg" disabled={readOnly}>Save profile</Button>
          {err && <ErrorBox error={err} />}
          {msg && <p className="text-sm text-slate-700" role="status">{msg}</p>}
        </div>
      </form>
    </Card>
  );
}

function Products({ products: { data, error, reload } }: { products: ReturnType<typeof useApi<Product[]>> }) {
  const { readOnly } = useSession();
  const [f, setF] = useState({ sku: "", name: "", category: "default", pack_type: "", mrp: "", ptr: "", brand: "", subcategory: "", launched_on: "" });
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorBox error={explainError(error)} onRetry={reload} />;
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
              type="button"
              className="min-h-11 px-2 text-sm text-problem-700 hover:underline"
              onClick={async () => {
                setMsg(null);
                await api(`/products/${p.id}`, { method: "DELETE" }).catch((e) => setMsg(explainError((e as Error).message)));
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
          className="mt-5 max-w-xl space-y-4 border-t border-line pt-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setMsg(null);
            try {
              await api("/products", {
                method: "POST",
                json: { ...f, pack_type: f.pack_type || null, brand: f.brand || null, subcategory: f.subcategory || null, launched_on: f.launched_on || null, mrp: f.mrp ? Number(f.mrp) : null, ptr: f.ptr ? Number(f.ptr) : null },
              });
              setF({ sku: "", name: "", category: "default", pack_type: "", mrp: "", ptr: "", brand: "", subcategory: "", launched_on: "" });
              reload();
              toast.success("Product added");
            } catch (err) {
              setMsg(explainError((err as Error).message));
            }
          }}
        >
          <h3 className="text-base font-semibold text-slate-900">Add a product</h3>
          <Field label="SKU" hint="Your product code. Example: LOT-100G">
            <input className={inputCls} required value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} />
          </Field>
          <Field label="Name" hint="Example: Cold cream 100 g">
            <input className={inputCls} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Category">
            <select className={inputCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="MRP (maximum retail price)" hint="Example: 120">
            <Unit unit="BDT"><input className={withUnit} type="number" inputMode="decimal" min={0} value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} /></Unit>
          </Field>
          <Field label="PTR (price to retailer)" hint="Example: 100">
            <Unit unit="BDT"><input className={withUnit} type="number" inputMode="decimal" min={0} value={f.ptr} onChange={(e) => setF({ ...f, ptr: e.target.value })} /></Unit>
          </Field>
          <Field label="Brand (optional)"><input className={inputCls} maxLength={64} value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} /></Field>
          <Field label="Subcategory (optional)" hint="Example: face cream"><input className={inputCls} maxLength={64} value={f.subcategory} onChange={(e) => setF({ ...f, subcategory: e.target.value })} /></Field>
          <Field label="Launch date (optional)" hint="The day the product came to the market"><input className={inputCls} type="date" value={f.launched_on} onChange={(e) => setF({ ...f, launched_on: e.target.value })} /></Field>
          <Button type="submit" size="lg" kind="secondary">Add product</Button>
        </form>
      )}
      {msg && <p className="mt-2 text-sm text-problem-700" role="alert">{msg}</p>}
    </Card>
  );
}

function EngineStatus({ data }: { data: Engines | undefined }) {
  if (!data) return null;
  return (
    <Card title="Engine results" aside={<Link className="underline" href="/company/upload">Rerun on the Upload data page</Link>}>
      <ul className="grid gap-2 text-sm sm:grid-cols-5">
        {Object.entries(data).map(([k, v]) => (
          <li key={k} className="rounded-lg bg-slate-50 p-2">
            <div className="font-medium capitalize">{k}</div>
            {v ? (
              <div className="text-xs text-slate-600">
                {v.blocked ? <span className="text-problem-700">{v.blocked}</span> : <>Ready · {stamp(v.finished_at)} · {num(v.seconds, 1)} s</>}
              </div>
            ) : (
              <div className="text-xs text-watch-700">Not run yet</div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function SetupPage() {
  const { company } = useSession();
  const products = useApi<Product[]>("/products");
  const engines = useApi<Engines>("/engines");
  const profileSet = !!company && Object.values(company.profile as unknown as Profile).some((v) => v != null && v !== "");
  const steps = setupSteps([profileSet, (products.data?.length ?? 0) > 0, !!engines.data && Object.values(engines.data).some(Boolean)]);
  return (
    <Page title="Company & products" back={DASH} icon="building" intro="Your company profile and the products you sell. The distribution and targets results use the profile; every page uses the product list. Products also come in with products.csv on the Upload data page." ready={!!company}>
      {steps.some((s) => s.state !== "done") && <Stepper label="First-time setup" steps={steps} />}
      <ProfileForm />
      <Products products={products} />
      <EngineStatus data={engines.data} />
    </Page>
  );
}
