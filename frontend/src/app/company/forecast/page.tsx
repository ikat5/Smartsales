"use client";
import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";
import { useUnits, zoneNames } from "@/lib/geo";
import { bdt, num, pct, shortDate, wapePct } from "@/lib/format";
import { useChartTheme } from "@/lib/chartTheme";
import { axisMin, forecastSentence } from "@/lib/sentences";
import { ChartFrame, axis, endLabel, grid, tooltip } from "@/components/kit/chart-frame";
import { Term } from "@/components/kit/term";
import { Figure } from "@/components/kit/figure";
import { Num, TagBadge } from "@/components/Tag";
import { Card, DASH, ErrorBox, Loading, NeedsAnalysis, Notice, Page, ProductPicker, Select, Stat, Table } from "@/components/ui";

type Level = "division" | "zone" | "district" | "upazila" | "union_or_ward";
type Row = { kind: "actual" | "forecast"; week_start: string; p10: number | null; p50: number; p90: number | null; value_p50: number };
type Acc = { wape_model: number; wape_seasonal_naive: number; wape_moving_average_8: number; beats_seasonal_naive?: boolean };
type Forecast = {
  tag: string;
  basis: "sales" | "starter";
  unit_id: string;
  weeks: string[];
  rows: Row[];
  drivers: { rank: number; text: string; effect_pct: number }[];
  drivers_level: { level: string; unit_id: string | null };
  accuracy: { series: Acc | null; upazila_product_week: Acc | null; division_product_week: Acc | null; sparse_model: string | null; backtest_weeks: number | null };
  notes: { intervals: string; future_promotions: string };
};
type Metrics = { metrics: { series_dense_lightgbm: Acc; series_sparse: Acc | null; dense_series: number; sparse_series: number; by_horizon_series: number[]; first_week: string; last_week: string; history_weeks?: number } };

const LEVELS: { value: Level; label: string }[] = [
  { value: "division", label: "Whole division" },
  { value: "zone", label: "Logistics zone" },
  { value: "district", label: "District" },
  { value: "upazila", label: "Upazila" },
  { value: "union_or_ward", label: "Union / ward" },
];

export default function ForecastPage() {
  const ct = useChartTheme(); // history is the ink line, so the one pink line is the story
  const [level, setLevel] = useState<Level>("division");
  const [unit, setUnit] = useState<string>("");
  const [product] = useProduct();
  const districts = useUnits("district").data;
  const listLevel = level === "zone" || level === "division" ? null : level;
  const units = useApi<{ features: { properties: { id: string; name: string; district_id: string | null } }[] }>(listLevel ? `/geo/units?level=${listLevel}&geometry=false` : null).data;
  const dname = useMemo(() => Object.fromEntries((districts?.features ?? []).map((f) => [f.properties.id, f.properties.name])), [districts]);
  const zones = zoneNames(districts);

  const unitOptions = useMemo(() => {
    if (level === "zone") return Object.entries(zones).sort().map(([z, n]) => ({ value: z, label: n }));
    if (!units) return [];
    return units.features
      .map((f) => ({ value: f.properties.id, label: level === "district" ? f.properties.name : `${f.properties.name} (${dname[f.properties.district_id ?? ""] ?? ""})` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [level, units, zones, dname]);
  const chosen = level === "division" ? "" : unit && unitOptions.some((o) => o.value === unit) ? unit : (unitOptions[0]?.value ?? "");
  const ready = level === "division" || !!chosen;
  const q = ready ? `/engines/forecast?level=${level}&product_id=${product}${chosen ? `&unit_id=${encodeURIComponent(chosen)}` : ""}` : null;
  const { data, error, notFound, reload } = useApi<Forecast>(q);
  const metrics = useApi<Metrics>("/engines/forecast/metrics").data;

  const chart = useMemo(() => {
    if (!data) return [];
    return data.rows.map((r) => ({
      week: r.week_start,
      actual: r.kind === "actual" ? r.p50 : undefined,
      p50: r.kind === "forecast" ? r.p50 : undefined,
      band: r.kind === "forecast" ? [r.p10 ?? r.p50, r.p90 ?? r.p50] : undefined,
      value: r.kind === "forecast" && r.value_p50 > 0 ? r.value_p50 : undefined,
    }));
  }, [data]);
  const fc = data?.rows.filter((r) => r.kind === "forecast") ?? [];
  const sum = (k: "p10" | "p50" | "p90" | "value_p50") => fc.reduce((s, r) => s + (r[k] ?? 0), 0);
  const tag = data?.tag;
  const past = (data?.rows.filter((r) => r.kind === "actual") ?? []).slice(-fc.length);
  const pastSum = past.reduce((s, r) => s + (r.p50 ?? 0), 0);
  const change = pastSum > 0 ? (sum("p50") / pastSum - 1) * 100 : null;
  const src = "Forecast engine (LightGBM + ADIDA), backtested on the last 8 weeks";
  const starter = data?.basis === "starter"; // no sales yet: an index (100 = average week of the year), not units
  const starterSrc = "Normal weather, festivals and flood access with planning assumptions; not learned from sales";
  const lastActual = chart.reduce((m, r, i) => (r.actual !== undefined ? i : m), -1);
  const yMin = axisMin(chart.flatMap((r) => [r.actual, r.p50, r.band?.[0]].filter((v): v is number => v !== undefined)));
  const first = fc[0];
  const answer = first ? forecastSentence({ mid: first.p50, low: first.p10, high: first.p90, period: `in the week of ${shortDate(first.week_start)}` }) : null;
  const level100 = fc.length ? sum("p50") / fc.length - 100 : 0;
  const peak = fc.reduce<Row | null>((m, r) => (!m || r.p50 > m.p50 ? r : m), null);
  const vsAverage = (v: number) => (Math.abs(v) < 0.5 ? "the same as" : v > 0 ? `${pct(v)} above` : `${pct(-v)} below`);

  if (notFound) return <Page title="Demand forecast" back={DASH} icon="chart"><NeedsAnalysis what="forecast" withoutSales /></Page>;

  return (
    <Page
      title="Demand forecast"
      back={DASH}
      icon="chart"
      intro={starter ? "When demand should rise and fall over the next 8 weeks, and why. Choose an area and a product below." : "How many units you can expect to sell each week for the next 8 weeks, a likely range, the main reasons, and how accurate the forecast was on past weeks. Choose an area and a product below."}
      ready={!!data || notFound}
      summary={data && fc.length > 0 && (starter ? (
        <>
          <p>From {shortDate(data.weeks[0])} to {shortDate(data.weeks[data.weeks.length - 1])} demand should be about <b>{vsAverage(level100)}</b> an average week of the year.</p>
          {peak && <p>The strongest week starts <b>{shortDate(peak.week_start)}</b>: {vsAverage(peak.p50 - 100)} average.</p>}
          {data.drivers[0] && <p>Main reason: {data.drivers[0].text.toLowerCase()}.</p>}
        </>
      ) : (
        <>
          <p>From {shortDate(data.weeks[0])} to {shortDate(data.weeks[data.weeks.length - 1])} expect about <b>{num(sum("p50"))} units</b> (worth {bdt(sum("value_p50"))}). It will most likely land between {num(sum("p10"))} and {num(sum("p90"))}.</p>
          {change != null && <p>That is <b>{change >= 0 ? `${pct(change)} more` : `${pct(-change)} less`}</b> than the last {past.length} weeks ({num(pastSum)} units).</p>}
          {data.drivers[0] && <p>Main reason: {data.drivers[0].text.toLowerCase()} compared with an average week.</p>}
        </>
      ))}
    >
      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <Select label="Area level" value={level} onChange={(v) => { setLevel(v); setUnit(""); }} options={LEVELS} testId="level" />
          <Select label="Area" value={chosen} onChange={setUnit} disabled={level === "division"} options={level === "division" ? [{ value: "", label: "Sylhet Division (all)" }] : unitOptions} testId="unit" />
          <ProductPicker />
        </div>
      </Card>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!data && !error && !notFound && <Loading what="Loading forecast" />}
      {data && starter && (
        <>
          <Notice>Estimate without sales data. It shows the pattern of demand, not units: 100 is an average week of the year. It uses planning assumptions about how weather and festivals move each product group, so its accuracy cannot be measured until you upload sales.</Notice>
          <ChartFrame
            title="Weekly demand index, next 8 weeks"
            tag={tag}
            source={starterSrc}
            answer={peak ? `Demand peaks in the week of ${shortDate(peak.week_start)}, ${vsAverage(peak.p50 - 100)} an average week.` : undefined}
            alt={`Line chart of the weekly demand index for the next 8 weeks, where 100 is an average week. ${peak ? `The peak is the week of ${shortDate(peak.week_start)} at ${num(peak.p50)}.` : ""}`}
            legend={[{ color: ct.highlight, label: "Demand index" }, { color: ct.second, label: "Average week of the year (100)", kind: "dashed" }]}
            empty={chart.length ? undefined : "No weeks to draw for this selection."}
            table={{ head: ["Week of", "Demand index"], align: ["left", "right"], rows: fc.map((r) => [shortDate(r.week_start), num(r.p50)]) }}
            testId="forecast-chart"
          >
            <ResponsiveContainer>
              <ComposedChart data={chart} margin={{ top: 18, right: 10, bottom: 0, left: 0 }}>
                <CartesianGrid {...grid(ct)} />
                <XAxis dataKey="week" tickFormatter={shortDate} minTickGap={24} {...axis(ct)} />
                <YAxis width={44} domain={[yMin, "auto"]} tickFormatter={(v) => num(v)} {...axis(ct)} axisLine={false} />
                <Tooltip {...tooltip(ct)} labelFormatter={(l) => `Week of ${shortDate(String(l))}`} formatter={(v: unknown) => num(v as number)} isAnimationActive={false} />
                <ReferenceLine y={100} stroke={ct.second} strokeDasharray="4 4" />
                <Line dataKey="p50" name="Demand index" stroke={ct.highlight} strokeWidth={2} dot={{ r: 3 }} label={endLabel(chart.length - 1, "Demand index", ct.highlight)} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </ChartFrame>
          <Card title="Why: the main drivers" aside={data.drivers_level.level === "division" ? "Whole division" : `Drivers shown for the ${data.drivers_level.level}`}>
            <ul className="space-y-2" data-testid="drivers">
              {data.drivers.map((d) => (
                <li key={d.rank} className="flex items-start gap-2 text-[15px]">
                  <span className={`shrink-0 rounded px-1.5 text-[13px] font-medium ${d.effect_pct >= 0 ? "bg-good-50 text-good-700" : "bg-problem-50 text-problem-700"}`}>{d.effect_pct >= 0 ? "Raises" : "Lowers"}</span>
                  <span className="min-w-0">{d.text}<TagBadge tag={tag} source={starterSrc} /></span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-500">Each line is how much that factor moves these 8 weeks compared with the average of the year.</p>
          </Card>
        </>
      )}
      {data && !starter && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Expected units, next 8 weeks" value={<Num tag={tag} source={src} date={data.weeks[0]}><Figure value={sum("p50")} unit="count" /></Num>} sub={<>Likely between {num(sum("p10"))} and {num(sum("p90"))}</>} />
            <Stat label="Expected value, next 8 weeks" value={<Num tag={tag} source="P50 units × price to retailer"><Figure value={sum("value_p50")} unit="bdt" /></Num>} sub="At price to retailer" />
            <Stat label="Forecast period" value={`${shortDate(data.weeks[0])} – ${shortDate(data.weeks[data.weeks.length - 1])}`} sub="Weekly, starting Mondays" />
          </div>
          <ChartFrame
            title="Weekly units: last 26 weeks and the next 8"
            tag={tag}
            source={src}
            date={data.weeks[0]}
            answer={answer ?? undefined}
            alt={`Line chart of actual weekly units and the forecast with its likely range. ${answer ?? ""}`}
            legend={[{ color: ct.main, label: "Actual sales" }, { color: ct.highlight, label: "Forecast" }, { color: ct.band, label: "Likely range", kind: "band" }]}
            note={<>The <Term word="Likely range">likely range</Term> is where the middle 8 of 10 possible outcomes fall. Intervals: {data.notes.intervals}. Future promotions: {data.notes.future_promotions}.</>}
            table={{ head: ["Week of", "Actual", "Forecast", "Likely range"], align: ["left", "right", "right", "right"], rows: data.rows.map((r) => [shortDate(r.week_start), r.kind === "actual" ? num(r.p50) : "–", r.kind === "forecast" ? num(r.p50) : "–", r.kind === "forecast" && r.p10 != null && r.p90 != null ? `${num(r.p10)} to ${num(r.p90)}` : "–"]) }}
            empty={chart.length ? undefined : "No weeks to draw for this selection."}
            testId="forecast-chart"
          >
            <ResponsiveContainer>
              <ComposedChart data={chart} margin={{ top: 18, right: 10, bottom: 0, left: 0 }}>
                <CartesianGrid {...grid(ct)} />
                <XAxis dataKey="week" tickFormatter={shortDate} minTickGap={24} {...axis(ct)} />
                <YAxis width={52} domain={[yMin, "auto"]} tickFormatter={(v) => num(v)} {...axis(ct)} axisLine={false} />
                <Tooltip
                  {...tooltip(ct)}
                  labelFormatter={(l) => `Week of ${shortDate(String(l))}`}
                  formatter={(v: unknown, name, item) => {
                    if (Array.isArray(v)) return `${num(v[0])} to ${num(v[1])} units`;
                    const val = (item?.payload as { value?: number } | undefined)?.value;
                    return name === "Forecast" && val ? `${num(v as number)} units (${bdt(val)})` : `${num(v as number)} units`;
                  }}
                  isAnimationActive={false}
                />
                <Area dataKey="band" name="Likely range" fill={ct.band} fillOpacity={ct.bandOpacity} stroke="none" isAnimationActive={false} />
                <Line dataKey="actual" name="Actual sales" stroke={ct.main} dot={false} strokeWidth={2} label={endLabel(lastActual, "Actual sales", ct.main)} isAnimationActive={false} />
                <Line dataKey="p50" name="Forecast" stroke={ct.highlight} strokeWidth={2} dot={{ r: 2 }} label={endLabel(chart.length - 1, "Forecast", ct.highlight)} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </ChartFrame>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Why: the main drivers" aside={data.drivers_level.level === "division" ? "Whole division" : `Drivers shown for the ${data.drivers_level.level}`}>
              {data.drivers.length ? (
                <ul className="space-y-2" data-testid="drivers">
                  {data.drivers.map((d) => (
                    <li key={d.rank} className="flex items-start gap-2 text-[15px]">
                      <span className={`shrink-0 rounded px-1.5 text-[13px] font-medium ${d.effect_pct >= 0 ? "bg-good-50 text-good-700" : "bg-problem-50 text-problem-700"}`}>{d.effect_pct >= 0 ? "Raises" : "Lowers"}</span>
                      <span className="min-w-0">{d.text}<TagBadge tag={tag} source="How much each factor moves the forecast model" /></span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No driver breakdown for this selection.</p>
              )}
              <p className="mt-3 text-xs text-slate-500">Each line is how much that factor moves the forecast compared with an average week.</p>
            </Card>
            <Card title="How accurate was it?" aside={data.accuracy.backtest_weeks ? `Backtest on the last ${data.accuracy.backtest_weeks} weeks. Error = WAPE, lower is better` : undefined}>
              {!data.accuracy.division_product_week ? (
                <Notice>Not enough sales history to test accuracy yet{metrics?.metrics.history_weeks ? ` (${metrics.metrics.history_weeks} weeks uploaded)` : ""}. The forecast still runs; accuracy appears once there is enough history for a backtest against last year.</Notice>
              ) : (
              <Table
                testId="accuracy"
                head={["Level", "Our model", "Same week last year", "8-week average"]}
                align={["left", "right", "right", "right"]}
                rows={[
                  ["Division × product × week", data.accuracy.division_product_week],
                  ["Upazila × product × week", data.accuracy.upazila_product_week],
                  ["Shop × product × week", data.accuracy.series],
                ].filter(([, a]) => a).map(([l, a]) => {
                  const x = a as Acc;
                  return [
                    l as string,
                    <Num key="m" tag={tag} source="Backtest" className={x.wape_model < x.wape_seasonal_naive ? "font-semibold text-emerald-700" : ""}>{wapePct(x.wape_model)}</Num>,
                    wapePct(x.wape_seasonal_naive),
                    wapePct(x.wape_moving_average_8),
                  ];
                })}
              />
              )}
              {metrics && metrics.metrics.series_sparse && data.accuracy.sparse_model && (
                <p className="mt-2 text-xs text-slate-600">
                  Slow sellers ({num(metrics.metrics.sparse_series)} shop-product series, {data.accuracy.sparse_model.toUpperCase()}): {wapePct(metrics.metrics.series_sparse.wape_model)} vs {wapePct(metrics.metrics.series_sparse.wape_seasonal_naive)} last year and {wapePct(metrics.metrics.series_sparse.wape_moving_average_8)} 8-week average
                  {metrics.metrics.series_sparse.wape_moving_average_8 < metrics.metrics.series_sparse.wape_model ? " (the simple average is better here)." : "."}
                </p>
              )}
            </Card>
          </div>
        </>
      )}
      {data && !data.rows.length && <Notice kind="warn">No forecast for this selection.</Notice>}
    </Page>
  );
}
