"use client";
import Link from "next/link";
import { useMemo } from "react";
import type { AlertList } from "@/lib/alerts";
import { attention, dhakaToday, kpis, type Inputs } from "@/lib/dashboard";
import type { ReportData } from "@/lib/report";
import { rangeDates, shopSalesPath, type ShopSales } from "@/lib/velocity";
import { useApi } from "@/lib/useApi";
import { BorderBeam } from "./fx/border-beam";
import { Icon } from "./Icon";
import { Figure } from "./kit/figure";
import { KpiTile } from "./kit/kpi-tile";
import { Skeleton } from "./kit/skeleton";
import { Sparkline } from "./kit/sparkline";
import { StatusPill } from "./kit/status-pill";
import { useSession } from "./Shell";
import { TagBadge } from "./Tag";

const SOURCE: Record<string, string> = { cash: "Cash book", output: "Production entry", present: "Attendance report" };

/** "What needs attention today" and today's figures, from the alerts, production, trade and field endpoints the app already has. */
export function AttentionToday({ week }: { week?: { sales: number[]; cash: number[] } }) {
  const { company } = useSession();
  const hasSales = !!company?.has_sales; // uploaded shop sales; without them the sales are the dealer lifting
  const today = useMemo(() => dhakaToday(new Date()), []);
  const alerts = useApi<AlertList>("/alerts?limit=20");
  const production = useApi<NonNullable<Inputs["production"]>>(`/factory/production?day=${today}`);
  const { prevFrom, to } = rangeDates(today, 30);
  const trade = useApi<ReportData>(`/trade/reports/daily-trade?date_from=${prevFrom}&date_to=${to}`); // the dashboard page asks for the same days
  const shop = useApi<ShopSales>(hasSales ? shopSalesPath(30) : null);
  const attendance = useApi<ReportData>(`/field/reports/attendance?date_from=${today}&date_to=${today}`);
  const all = [alerts, production, trade, attendance, ...(hasSales ? [shop] : [])];
  const settled = !!company && all.every((h) => h.data !== undefined || h.error !== null || h.notFound);

  if (!settled) {
    return (
      <>
        <Skeleton className="min-h-44 rounded-2xl sm:col-span-2 lg:col-span-4" />
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="min-h-32 rounded-2xl lg:col-span-3" />)}
      </>
    );
  }
  const inputs: Inputs = { alerts: alerts.data, production: production.data, trade: trade.data, attendance: attendance.data, shop: hasSales ? shop.data : null };
  const lines = week && { ...week, sales: hasSales ? (shop.data?.rows ?? []).slice(-7).map((r) => r.sales) : week.sales };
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
            <KpiTile label={k.label} value={<span className="flex items-center justify-between gap-2"><Figure value={k.value} unit={k.unit} />{lines && (k.id === "sales" || k.id === "cash") && lines[k.id].some((v) => v > 0) && <Sparkline values={lines[k.id]} label={`${k.label}, last 7 days`} />}</span>} delta={k.delta} sub={<>{k.sub ?? (k.value == null ? "Nothing recorded yet today" : "")} {k.link && <><Link href={k.link.href} className="font-medium text-ink underline">{k.link.text}</Link>{" "}</>}{k.value != null && <TagBadge tag={k.tag} source={SOURCE[k.id] ?? (hasSales ? "Uploaded sales file" : "Trade daily report")} date={today} />}</>} />
          </div>
        ))}
      </div>
    </>
  );
}
