"use client";
import NumberFlow from "@number-flow/react";
import Link from "next/link";
import { useMemo } from "react";
import type { AlertList } from "@/lib/alerts";
import { attention, dhakaToday, kpis, type Inputs, type Kpi } from "@/lib/dashboard";
import type { ReportData } from "@/lib/report";
import { useApi } from "@/lib/useApi";
import { Icon } from "./Icon";
import { KpiTile } from "./kit/kpi-tile";
import { Skeleton } from "./kit/skeleton";
import { StatusPill } from "./kit/status-pill";
import { TagBadge } from "./Tag";

const SOURCE: Record<string, string> = { sales: "Trade daily report", cash: "Trade daily report", output: "Production entry", present: "Attendance report" };

function Value({ k }: { k: Kpi }) {
  if (k.value == null) return <span className="text-slate-600">–</span>;
  return <NumberFlow value={k.value} locales="en-IN" respectMotionPreference prefix={k.unit === "bdt" ? "৳" : undefined} suffix={k.unit === "kg" ? " kg" : undefined} format={{ maximumFractionDigits: 0 }} />;
}

/** "What needs attention today" and today's figures, from the alerts, production, trade and field endpoints the app already has. */
export function AttentionToday() {
  const today = useMemo(() => dhakaToday(new Date()), []);
  const alerts = useApi<AlertList>("/alerts?limit=20");
  const production = useApi<NonNullable<Inputs["production"]>>(`/factory/production?day=${today}`);
  const trade = useApi<ReportData>("/trade/reports/daily-trade");
  const attendance = useApi<ReportData>(`/field/reports/attendance?date_from=${today}&date_to=${today}`);
  const all = [alerts, production, trade, attendance];
  const settled = all.every((h) => h.data !== undefined || h.error !== null || h.notFound);

  if (!settled) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading today's summary">
        <Skeleton className="min-h-44 rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="min-h-32 rounded-2xl" />)}</div>
      </div>
    );
  }
  const inputs: Inputs = { alerts: alerts.data, production: production.data, trade: trade.data, attendance: attendance.data };
  const a = attention(inputs, today);
  const worst = a.items[0]?.status ?? (a.notLoaded.length ? null : "good");
  return (
    <div className="space-y-4">
      <section aria-labelledby="attention-title" data-testid="attention" className="min-h-44 rounded-2xl border border-line bg-white p-5 shadow-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {worst && <StatusPill status={worst} />}
          <h2 id="attention-title" className="text-lg font-semibold text-balance text-slate-900">{a.headline}</h2>
        </div>
        {a.items.length > 0 && (
          <ul className="mt-3 divide-y divide-line">
            {a.items.map((i, n) => (
              <li key={i.id} data-testid={`attention-${i.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <StatusPill status={i.status} />
                <span className="min-w-0 flex-1 basis-48 text-[15px] text-slate-900">{i.text}</span>
                <Link href={i.href} className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition-[transform,background-color] duration-[120ms] ease-(--ease-out) active:scale-[0.97] ${n === 0 ? "bg-brand-700 text-white hover:bg-brand-800" : "text-brand-700 ring-1 ring-line hover:bg-slate-50"}`}>{i.action} <Icon name="arrow" className="h-4 w-4" /></Link>
              </li>
            ))}
          </ul>
        )}
        {a.more > 0 && <p className="mt-2 text-sm text-slate-600">And {a.more} more.</p>}
        {a.notLoaded.length > 0 && (
          <p role="status" className="mt-3 text-sm text-slate-700">
            Could not load {new Intl.ListFormat("en").format(a.notLoaded)}.{" "}
            <button type="button" className="min-h-11 font-medium text-brand-700 underline" onClick={() => all.filter((h) => h.data === undefined).forEach((h) => h.reload())}>Try again</button>
          </p>
        )}
      </section>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="kpis">
        {kpis(inputs, today).map((k) => (
          <div key={k.id} className="min-h-32 [&>div]:h-full">
            <KpiTile label={k.label} value={<Value k={k} />} delta={k.delta} sub={<>{k.value == null ? "Nothing recorded yet today " : k.sub ? `${k.sub} ` : ""}<TagBadge tag={k.tag} source={SOURCE[k.id]} date={today} /></>} />
          </div>
        ))}
      </div>
    </div>
  );
}
