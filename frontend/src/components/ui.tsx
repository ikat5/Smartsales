"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "./Icon";
import { useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";

/**
 * Page frame. `back` adds a link to the dashboard; `summary` is the plain-language answer shown first ("In short").
 */
export function Page({ title, intro, children, ready = true, back, summary, icon }: { title: string; intro?: React.ReactNode; children: React.ReactNode; ready?: boolean; back?: { href: string; label: string }; summary?: React.ReactNode; icon?: IconName }) {
  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6" data-ready={ready ? "1" : undefined}>
      {back && (
        <Link href={back.href} className="inline-flex items-center gap-1 text-sm text-teal-800 hover:underline" data-testid="back">
          <Icon name="back" className="h-4 w-4" /> {back.label}
        </Link>
      )}
      <header className="flex items-start gap-3">
        {icon && <span className="mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-teal-50 text-teal-700"><Icon name={icon} className="h-6 w-6" /></span>}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {intro && <p className="mt-1 max-w-3xl text-sm text-slate-600">{intro}</p>}
        </div>
      </header>
      {summary && (
        <section className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50 to-white p-4 sm:p-5" data-testid="summary">
          <div className="text-xs font-semibold uppercase tracking-wide text-teal-800">In short</div>
          <div className="mt-1.5 space-y-1.5 text-[15px] leading-relaxed text-slate-800">{summary}</div>
        </section>
      )}
      {children}
    </div>
  );
}

/** Shown when there are no results yet (the API answered 404), with the next step to take. */
export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center" data-testid="empty">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-500"><Icon name="info" className="h-6 w-6" /></div>
      <h2 className="mt-3 text-base font-semibold text-slate-900">{title}</h2>
      {children && <div className="mx-auto mt-1 max-w-lg text-sm text-slate-600">{children}</div>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

export function LinkButton({ href, children, kind = "primary" }: { href: string; children: React.ReactNode; kind?: "primary" | "secondary" }) {
  const cls = kind === "primary" ? "bg-teal-700 text-white hover:bg-teal-800" : "bg-white text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50";
  return <Link href={href} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium shadow-sm ${cls}`}>{children}</Link>;
}

export function Card({ title, aside, children, className = "" }: { title?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}>
      {(title || aside) && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          {title && <h2 className="text-base font-semibold text-slate-900">{title}</h2>}
          {aside && <div className="min-w-0 max-w-full text-xs text-slate-500">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-semibold text-slate-900">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-600">{sub}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block min-w-0 text-sm">
      <span className="mb-1 block font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "w-full max-w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 shadow-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600 disabled:bg-slate-100 disabled:text-slate-500";

export function Select<T extends string | number>({ value, onChange, options, label, disabled, testId }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; disabled?: boolean; testId?: string }) {
  return (
    <Field label={label}>
      <select
        data-testid={testId}
        className={inputCls}
        value={String(value)}
        disabled={disabled}
        onChange={(e) => {
          const o = options.find((x) => String(x.value) === e.target.value);
          if (o) onChange(o.value);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Button({ children, onClick, kind = "primary", disabled, type = "button", testId }: { children: React.ReactNode; onClick?: () => void; kind?: "primary" | "secondary" | "danger"; disabled?: boolean; type?: "button" | "submit"; testId?: string }) {
  const cls = {
    primary: "bg-teal-700 text-white hover:bg-teal-800",
    secondary: "bg-white text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50",
    danger: "bg-rose-700 text-white hover:bg-rose-800",
  }[kind];
  return (
    <button data-testid={testId} type={type} onClick={onClick} disabled={disabled} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium shadow-sm disabled:cursor-not-allowed disabled:opacity-50 ${cls}`}>
      {children}
    </button>
  );
}

export function Toggle<T extends string>({ value, onChange, options, testId, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; testId?: string; label?: string }) {
  return (
    <div className="inline-flex flex-wrap rounded-md bg-slate-100 p-0.5" role="radiogroup" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded px-2.5 py-1 text-sm ${value === o.value ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return <div className="animate-pulse rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{what}…</div>;
}

export function ErrorBox({ error }: { error: string }) {
  return <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">{error}</div>;
}

export function Notice({ children, kind = "info" }: { children: React.ReactNode; kind?: "info" | "warn" }) {
  const cls = kind === "warn" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900";
  return <div className={`rounded-xl border p-3 text-sm ${cls}`}>{children}</div>;
}

export function Details({ summary, children }: { summary: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-slate-200">
      <button className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-slate-700" onClick={() => setOpen(!open)} aria-expanded={open}>
        {summary}
        <span aria-hidden>{open ? "−" : "+"}</span>
      </button>
      {open && <div className="border-t border-slate-200 p-3">{children}</div>}
    </div>
  );
}

export function Table({ head, rows, testId }: { head: React.ReactNode[]; rows: React.ReactNode[][]; testId?: string }) {
  return (
    <div className="overflow-x-auto" data-testid={testId}>
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-2 py-2 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-slate-100 align-top last:border-0">
              {r.map((c, j) => (
                <td key={j} className="px-2 py-2">{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Bar({ value, max = 100, mark, color = "bg-teal-600" }: { value: number; max?: number; mark?: [number, number]; color?: string }) {
  const w = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="relative h-3 w-full rounded bg-slate-100">
      {mark && <div className="absolute inset-y-0 bg-emerald-100" style={{ left: `${(mark[0] / max) * 100}%`, width: `${((mark[1] - mark[0]) / max) * 100}%` }} />}
      <div className={`absolute inset-y-0 left-0 rounded ${color}`} style={{ width: `${w}%` }} />
    </div>
  );
}

/** Empty state for an analysis page with no results yet. */
export function NeedsAnalysis({ what, withoutSales }: { what: string; withoutSales?: boolean }) {
  return (
    <Empty title={`No ${what} yet`} action={<><LinkButton href="/company">Go to dashboard</LinkButton><LinkButton href="/company/upload" kind="secondary">Upload data</LinkButton></>}>
      {withoutSales
        ? <>Press <b>Run analysis</b> on the dashboard. With no sales data yet you get an estimate from weather, festivals, census and existing shops; upload your sales for results of your own.</>
        : <>Upload your products, shops and sales, then press <b>Run analysis</b> on the dashboard. Results appear here when it finishes.</>}
    </Empty>
  );
}

export const DASH = { href: "/company", label: "Dashboard" };

/** The product chosen on any page applies to every page. Pages that need one product use the first when "all" is chosen. */
export function ProductPicker({ allowAll = true, testId = "product" }: { allowAll?: boolean; testId?: string }) {
  const list = useApi<{ id: number; name: string }[]>("/engines/products").data;
  const products = list ?? [];
  const [pid, setPid] = useProduct();
  // a choice left over from another company (same browser) is not one of these products: back to all
  useEffect(() => { if (list && pid && !list.some((p) => p.id === pid)) setPid(0); }, [list, pid, setPid]);
  const value = allowAll || pid ? pid : (products[0]?.id ?? 0);
  return <Select label="Product" value={value} onChange={setPid} testId={testId} options={[...(allowAll ? [{ value: 0, label: "All products" }] : []), ...products.map((p) => ({ value: p.id, label: p.name }))]} />;
}
