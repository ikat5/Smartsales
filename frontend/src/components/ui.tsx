"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "./Icon";
import { WAKING } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";
import type { Status } from "@/lib/status";
import { KpiTile, type Delta } from "./kit/kpi-tile";
import { SegmentedControl } from "./kit/segmented";
import { Skeleton } from "./kit/skeleton";
import { useApp } from "./app/AppContext";
import { AppPage } from "./app/AppPage";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./kit/collapsible";

/**
 * Page frame. `back` adds a link to the dashboard; `summary` is the plain-language answer shown first ("In short").
 */
export function Page({ title, intro, children, ready = true, back, summary, action }: { title: string; intro?: React.ReactNode; children: React.ReactNode; ready?: boolean; back?: { href: string; label: string }; summary?: React.ReactNode; icon?: IconName; action?: React.ReactNode }) {
  const app = useApp();
  if (app && !app.wide) return <AppPage title={title} intro={intro} ready={ready} back={back?.href} action={action}>{children}</AppPage>;
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6" data-ready={ready ? "1" : undefined}>
      {back && (
        <Link href={back.href} className="-my-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink hover:underline" data-testid="back">
          <Icon name="back" className="h-4 w-4" /> {back.label}
        </Link>
      )}
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-[28px] sm:leading-[34px]">{title}</h1>
          {intro && <p className="mt-1 max-w-[65ch] text-[15px] text-ink-2">{intro}</p>}
        </div>
        {action && <div className="flex shrink-0 flex-wrap gap-2">{action}</div>}
      </header>
      {summary && (
        <section className="rounded-2xl border border-hairline bg-surface p-4 sm:p-5" data-testid="summary">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink-2"><Icon name="info" className="h-4 w-4" /> In short</h2>
          <div className="mt-1.5 max-w-[75ch] space-y-1.5 text-[15px] leading-relaxed text-ink">{summary}</div>
        </section>
      )}
      {children}
    </div>
  );
}

/** Shown when there are no results yet (the API answered 404), with the next step to take. */
export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-hairline-strong bg-surface p-8 text-center" data-testid="empty">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children && <div className="mx-auto mt-1 max-w-lg text-[15px] text-ink-2">{children}</div>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

// Buttons and link buttons share one look: press feedback at 0.97 in 120 ms; hover colour only on pointer devices (Tailwind's hover).
const BTN = "inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-[transform,background-color,box-shadow] duration-[120ms] ease-(--ease-out) active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";
const KIND = {
  primary: "bg-action text-on-action hover:bg-action-hover",
  secondary: "bg-surface text-ink ring-1 ring-inset ring-hairline-strong hover:bg-subtle",
  danger: "bg-problem-700 text-white hover:bg-problem-600",
};
const SIZE = { md: "min-h-11 px-4 py-2 text-sm sm:min-h-10", lg: "min-h-12 px-5 py-2.5 text-base" };

export function LinkButton({ href, children, kind = "primary", size = "md" }: { href: string; children: React.ReactNode; kind?: "primary" | "secondary"; size?: "md" | "lg" }) {
  return <Link href={href} data-kind={kind} data-size={size} className={`${BTN} ${KIND[kind]} ${SIZE[size]}`}>{children}</Link>;
}

export function Card({ title, aside, children, className = "" }: { title?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section data-card className={`min-w-0 rounded-2xl border border-hairline bg-surface p-4 shadow-card sm:p-5 ${className}`}>
      {(title || aside) && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          {title && <h2 className="font-display text-[17px] font-bold tracking-[-0.01em] text-ink">{title}</h2>}
          {aside && <div className="min-w-0 max-w-full text-[13px] text-ink-3">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A KPI tile. `delta` comes from `deltaSentence`, `status` from `statusFor`. */
export function Stat({ label, value, sub, delta, status }: { label: string; value: React.ReactNode; sub?: React.ReactNode; delta?: Delta | null; status?: Status | null }) {
  return <KpiTile label={label} value={value} sub={sub} delta={delta} status={status} />;
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block min-w-0 text-sm">
      <span className="mb-1 block font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-3">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "w-full max-w-full min-w-0 min-h-11 rounded-[10px] border border-hairline-strong bg-surface px-3 py-2 text-base text-ink placeholder:text-ink-3 sm:min-h-10 sm:text-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-[color:var(--sg-ring)]/25 disabled:bg-subtle disabled:text-ink-3";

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

/** `loading` keeps the label and blocks a second press while the request runs. */
export function Button({ children, onClick, kind = "primary", disabled, type = "button", testId, size = "md", loading }: { children: React.ReactNode; onClick?: () => void; kind?: "primary" | "secondary" | "danger"; disabled?: boolean; type?: "button" | "submit"; testId?: string; size?: "md" | "lg"; loading?: boolean }) {
  return (
    <button data-testid={testId} type={type} onClick={onClick} disabled={disabled || loading} aria-busy={loading || undefined} data-kind={kind} data-size={size} className={`${BTN} ${KIND[kind]} ${SIZE[size]}`}>
      {children}
    </button>
  );
}

export function Toggle<T extends string>(props: { value: T | undefined; onChange: (v: T) => void; options: { value: T; label: string }[]; testId?: string; label?: string }) {
  return <SegmentedControl {...props} />;
}

/** Grey lines where content will be; screen readers hear `what`. */
export function Loading({ what = "Loading" }: { what?: string }) {
  const { t } = useLang();
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setWaking((e as CustomEvent<boolean>).detail);
    window.addEventListener(WAKING, on);
    return () => window.removeEventListener(WAKING, on);
  }, []);
  return (
    <div role="status" aria-busy="true" className="space-y-3 rounded-2xl border border-hairline bg-surface p-5 shadow-card">
      {waking ? <p className="text-base text-ink" data-testid="waking">{t("waking")}</p> : <span className="sr-only">{what}…</span>}
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-4/5" />
    </div>
  );
}

/** What went wrong (the message says what to fix) and, with `onRetry`, a Try again button. */
export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-problem-50 p-4 text-sm" role="alert">
      <Icon name="alert" className="mt-0.5 h-5 w-5 shrink-0 text-problem-700" />
      <div className="min-w-0 flex-1 space-y-3">
        <p className="text-red-950">{error}</p>
        {onRetry && <Button kind="secondary" onClick={onRetry}>Try again</Button>}
      </div>
    </div>
  );
}

const NOTICE = {
  info: { icon: "info", cls: "border-sky-200 bg-info-50 text-sky-950", ic: "text-info-700" },
  warn: { icon: "alert", cls: "border-amber-300 bg-watch-50 text-amber-950", ic: "text-watch-700" },
  success: { icon: "check", cls: "border-emerald-200 bg-good-50 text-emerald-950", ic: "text-good-700" },
  problem: { icon: "alert", cls: "border-red-200 bg-problem-50 text-red-950", ic: "text-problem-700" },
};
export function Notice({ children, kind = "info" }: { children: React.ReactNode; kind?: "info" | "warn" | "success" | "problem" }) {
  const n = NOTICE[kind];
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border p-3 text-sm ${n.cls}`}>
      <Icon name={n.icon} className={`mt-px h-[18px] w-[18px] shrink-0 ${n.ic}`} />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

export function Details({ summary, children }: { summary: string; children: React.ReactNode }) {
  return (
    <Collapsible className="rounded-xl border border-hairline bg-surface">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-ink hover:bg-subtle">
        {summary}
        <Icon name="chevron" className="h-4 w-4 shrink-0 text-ink-3 transition-transform duration-150 ease-(--ease-out) group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t border-hairline p-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

// Sticky header on scroll; on phones the first column stays pinned while the rest scrolls sideways.
const PIN_HEAD = "sticky top-0 z-[2] bg-subtle shadow-[inset_0_-1px_0_var(--sg-hairline)] first:left-0 first:z-[3] sm:first:left-auto sm:first:z-[2]";
const PIN_CELL = "first:sticky first:left-0 first:z-[1] first:bg-surface sm:first:static sm:first:bg-transparent";
const PIN_FOOT = "sticky bottom-0 z-[2] bg-subtle shadow-[inset_0_1px_0_var(--sg-hairline)] first:left-0 first:z-[3] sm:first:left-auto sm:first:z-[2]";
const ALIGN = { left: "text-left", right: "text-right", center: "text-center" };

/** `align` per column (numbers "right"); `caption` names the table for screen readers; `foot` keeps a totals row visible. */
export function Table({ head, rows, foot, testId, align, caption }: { head: React.ReactNode[]; rows: React.ReactNode[][]; foot?: React.ReactNode[]; testId?: string; align?: ("left" | "right" | "center")[]; caption?: React.ReactNode }) {
  const al = (j: number) => ALIGN[align?.[j] ?? "left"];
  const cellAl = (j: number) => (align?.[j] === "right" ? "text-right font-mono" : al(j));
  return (
    <div className="max-h-[75vh] overflow-auto" data-testid={testId}>
      <table className="min-w-full text-sm tabular-nums">
        {caption && <caption className="pb-2 text-left text-sm text-ink-2">{caption}</caption>}
        <thead>
          <tr className="text-[13px] text-ink-3">
            {head.map((h, i) => (
              <th key={i} scope="col" className={`whitespace-nowrap px-2 py-2 font-medium ${PIN_HEAD} ${al(i)}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-hairline align-top last:border-0 hover:bg-subtle">
              {r.map((c, j) => (
                <td key={j} className={`px-2 py-2 ${PIN_CELL} ${cellAl(j)}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr className="font-semibold text-ink">
              {foot.map((c, j) => (
                <td key={j} className={`whitespace-nowrap px-2 py-2 ${PIN_FOOT} ${cellAl(j)}`}>{c}</td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** `label` says in words what the bar shows, for screen readers ("62% of target"). */
export function Bar({ value, max = 100, mark, color = "bg-teal-600", label }: { value: number; max?: number; mark?: [number, number]; color?: string; label?: string }) {
  const w = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="relative h-3 w-full overflow-hidden rounded-full bg-subtle" role={label ? "img" : undefined} aria-label={label}>
      {mark && <div className="absolute inset-y-0 bg-emerald-100" style={{ left: `${(mark[0] / max) * 100}%`, width: `${((mark[1] - mark[0]) / max) * 100}%` }} />}
      <div className={`absolute inset-y-0 left-0 rounded-full ${color}`} style={{ width: `${w}%` }} />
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
