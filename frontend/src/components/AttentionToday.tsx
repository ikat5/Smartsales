"use client";
import Link from "next/link";
import { useMemo } from "react";
import type { AlertList } from "@/lib/alerts";
import { attention, dhakaToday, kpis, type Inputs } from "@/lib/dashboard";
import type { ReportData } from "@/lib/report";
import { useApi } from "@/lib/useApi";
import { BorderBeam } from "./fx/border-beam";
import { Icon } from "./Icon";
import { Figure } from "./kit/figure";
import { KpiTile } from "./kit/kpi-tile";
import { Skeleton } from "./kit/skeleton";
import { Sparkline } from "./kit/sparkline";
import { StatusPill } from "./kit/status-pill";
import { TagBadge } from "./Tag";

const SOURCE: Record<string, string> = { sales: "Trade daily report", cash: "Trade daily report", output: "Production entry", present: "Attendance report" };

/** "What needs attention today" and today's figures, from the alerts, production, trade and field endpoints the app already has. */
export function AttentionToday({ week }: { week?: { sales: number[]; cash: number[] } }) {
  const today = useMemo(() => dhakaToday(new Date()), []);
  const alerts = useApi<AlertList>("/alerts?limit=20");
  const production = useApi<NonNullable<Inputs["production"]>>(`/factory/production?day=${today}`);
  const trade = useApi<ReportData>("/trade/reports/daily-trade");
  const attendance = useApi<ReportData>(`/field/reports/attendance?date_from=${today}&date_to=${today}`);
  const all = [alerts, production, trade, attendance];
  const settled = all.every((h) => h.data !== undefined || h.error !== null || h.notFound);

  if (!settled) {
    return (
      <>
        <Skeleton className="min-h-44 rounded-2xl sm:col-span-2 lg:col-span-4" />
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="min-h-32 rounded-2xl lg:col-span-3" />)}
      </>
    );
  }
  const inputs: Inputs = { alerts: alerts.data, production: production.data, trade: trade.data, attendance: attendance.data };
  const a = attention(inputs, today);
  const worst = a.items[0]?.status ?? (a.notLoaded.length ? null : "good");
  return (
    <>
      <section aria-labelledby="attention-title" data-testid="attention" className="min-h-44 min-w-0 rounded-2xl border border-hairline bg-surface p-5 shadow-card sm:col-span-2 lg:col-span-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {worst && <StatusPill status={worst} />}
          <h2 id="attention-title" className="font-display text-[17px] font-bold text-balance text-ink">{a.headline}</h2>
        </div>
        {a.items.length > 0 && (
          <ul className="mt-3 divide-y divide-hairline">
            {a.items.map((i, n) => {
              const row = (

              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <StatusPill status={i.status} />
                <span className="min-w-0 flex-1 basis-48 text-[15px] text-ink">{i.text}</span>
                <Link href={i.href} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-ink ring-1 ring-hairline-strong transition-[transform,background-color] duration-[120ms] ease-(--ease-out) hover:bg-subtle active:scale-[0.97]">{i.action} <Icon name="arrow" className="h-4 w-4" /></Link>
              </div>
              );
              return <li key={i.id} data-testid={`attention-${i.id}`}>{n === 0 ? <BorderBeam className="rounded-xl px-3">{row}</BorderBeam> : row}</li>;
            })}
          </ul>
        )}
        {a.more > 0 && <p className="mt-2 text-sm text-ink-2">And {a.more} more.</p>}
        {a.notLoaded.length > 0 && (
          <p role="status" className="mt-3 text-sm text-ink-2">
            Could not load {new Intl.ListFormat("en").format(a.notLoaded)}.{" "}
            <button type="button" className="min-h-11 font-medium text-ink underline" onClick={() => all.filter((h) => h.data === undefined).forEach((h) => h.reload())}>Try again</button>
          </p>
        )}
      </section>
      <div className="contents" data-testid="kpis">
        {kpis(inputs, today).map((k) => (
          <div key={k.id} className="min-h-32 min-w-0 lg:col-span-3 [&>div]:h-full">
            <KpiTile label={k.label} value={<span className="flex items-center justify-between gap-2"><Figure value={k.value} unit={k.unit} />{week && (k.id === "sales" || k.id === "cash") && <Sparkline values={week[k.id]} label={`${k.label}, last 7 days`} />}</span>} delta={k.delta} sub={<>{k.value == null ? "Nothing recorded yet today " : k.sub ? `${k.sub} ` : ""}<TagBadge tag={k.tag} source={SOURCE[k.id]} date={today} /></>} />
          </div>
        ))}
      </div>
    </>
  );
}
