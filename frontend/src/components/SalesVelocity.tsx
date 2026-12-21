"use client";
import { useMemo, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { dhakaToday } from "@/lib/dashboard";
import { bdt, deltaSentence, longDate, shortDate } from "@/lib/format";
import { useChartTheme } from "@/lib/chartTheme";
import { rangeDates, total, velocitySeries, type Point, type Range } from "@/lib/velocity";
import type { ReportData } from "@/lib/report";
import { useApi } from "@/lib/useApi";
import { Icon } from "./Icon";
import { axis } from "./kit/chart-frame";
import { Figure } from "./kit/figure";
import { SegmentedControl } from "./kit/segmented";
import { Skeleton } from "./kit/skeleton";
import { Details, ErrorBox, Table } from "./ui";

const OPTIONS = [7, 30, 90].map((n) => ({ value: String(n), label: `${n}D` }));
const BOX = "h-[180px] w-full sm:h-[220px]";

/** The oversized rolling figure with a period switch; hovering or dragging across the chart shows that day instead of the total. */
export function SalesVelocity() {
  const ct = useChartTheme();
  const [range, setRange] = useState<Range>(30);
  const [scrub, setScrub] = useState<Point | null>(null);
  const today = useMemo(() => dhakaToday(new Date()), []);
  const { from, to, prevFrom, prevTo } = rangeDates(today, range);
  const api = useApi<ReportData>(`/trade/reports/daily-trade?date_from=${prevFrom}&date_to=${to}`);
  const current = useMemo(() => velocitySeries(api.data, from, to), [api.data, from, to]);
  const sum = total(current);
  const delta = api.data ? deltaSentence(sum, total(velocitySeries(api.data, prevFrom, prevTo)), `previous ${range} days`) : null;

  return (
    <section className="min-w-0 rounded-2xl border border-hairline bg-surface p-5 shadow-card" data-testid="velocity">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-[17px] font-bold tracking-[-0.01em] text-ink">Sales</h2>
        <SegmentedControl label="Period" testId="velocity-range" value={String(range) as `${Range}`} onChange={(v) => { setRange(Number(v) as Range); setScrub(null); }} options={OPTIONS} />
      </div>
      {api.error && api.data === undefined ? (
        <div className="mt-3"><ErrorBox error="Could not load sales." onRetry={api.reload} /></div>
      ) : api.data === undefined ? (
        <Skeleton className={`mt-3 h-[260px] rounded-xl sm:h-[310px]`} />
      ) : (
        <>
          <div className="mt-2" data-testid="velocity-figure"><Figure value={scrub?.sales ?? sum} unit="bdt" className="text-[44px] leading-[48px] tracking-[-0.03em] sm:text-[56px] sm:leading-[60px]" /></div>
          <div className="flex min-h-5 flex-wrap items-center gap-x-3 text-[13px] text-ink-3">
            <span data-testid="velocity-label">{scrub ? longDate(scrub.day) : `Last ${range} days`}</span>
            {delta && <span className="inline-flex items-center gap-1 text-ink-2"><Icon name={delta.dir === "same" ? "minus" : delta.dir} className="h-3.5 w-3.5" />{delta.text}</span>}
          </div>
          {sum === 0 && <p className="text-[13px] text-ink-3">No sales recorded in this period</p>}
          <div role="img" aria-label={`Sales per day for the last ${range} days, total ${bdt(sum)}${delta ? `, ${delta.text}` : ""}`} className={`mt-3 ${BOX}`} data-testid="velocity-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={current} margin={{ top: 4, right: 8, bottom: 0, left: 8 }} onMouseMove={(s) => s.activeTooltipIndex != null && setScrub(current[Number(s.activeTooltipIndex)] ?? null)} onMouseLeave={() => setScrub(null)}>
                <XAxis dataKey="day" interval={range === 7 ? 0 : 6} tickFormatter={shortDate} {...axis(ct)} />
                <Tooltip content={() => null} cursor={{ stroke: ct.crosshair, strokeWidth: 1 }} />
                <Area dataKey="sales" stroke={ct.main} strokeWidth={1.5} fill={ct.mainFill} isAnimationActive={false} activeDot={{ r: 4, fill: ct.highlight, stroke: ct.tooltipBg, strokeWidth: 2 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3"><Details summary="See these numbers in a table"><Table head={["Day", "Sales"]} align={["left", "right"]} rows={current.map((p) => [longDate(p.day), bdt(p.sales)])} /></Details></div>
        </>
      )}
    </section>
  );
}
