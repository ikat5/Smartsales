"use client";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ProductionWorkspace } from "@/app/production/ProductionWorkspace";
import { Figure } from "@/components/kit/figure";
import { Sheet } from "@/components/kit/sheet";
import { StatusPill } from "@/components/kit/status-pill";
import { TagBadge } from "@/components/Tag";
import {
  Button,
  Card,
  DASH,
  Empty,
  ErrorBox,
  Field,
  LinkButton,
  Loading,
  Notice,
  Page,
  Stat,
  Table,
  Toggle,
  inputCls,
} from "@/components/ui";
import { download } from "@/lib/api";
import { useChartTheme, type ChartTheme } from "@/lib/chartTheme";
import { axis, grid, tooltip } from "@/components/kit/chart-frame";
import { longDate, num, pct, shortDate } from "@/lib/format";
import { filterSummary } from "@/lib/report";
import { statusFor } from "@/lib/status";
import { useApi } from "@/lib/useApi";
import {
  buildConsumptionChartData,
  buildFactoryReportUrl,
  buildWastageChartData,
  trendMeta,
  wastageStatus,
  type ConsumptionReport,
  type WastageChartPoint,
  type WastageReport,
} from "@/lib/wastage";

type ViewMode = "reports" | "entry";

function WastageDot(props: {
  ct: ChartTheme;
  cx?: number;
  cy?: number;
  payload?: WastageChartPoint;
}) {
  const { ct, cx, cy, payload } = props;
  if (cx == null || cy == null || !payload || payload.wastage_pct == null) return null;
  const fill = payload.high_wastage ? ct.problem : ct.main;
  return <circle cx={cx} cy={cy} r={payload.high_wastage ? 5 : 3.5} fill={fill} stroke={ct.tooltipBg} strokeWidth={1.5} />;
}

// A day is a problem, a data error is something to check (watch); both always carry their word.
const PILL = { ok: "good", high_wastage: "problem", data_error: "watch" } as const;

export default function CompanyFactoryPage() {
  const ct = useChartTheme();
  const [view, setView] = useState<ViewMode>("reports");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [sheet, setSheet] = useState(false);
  const [downloadErr, setDownloadErr] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(typed), 300);
    return () => clearTimeout(t);
  }, [typed]);

  const filterParams = useMemo(
    () => ({ dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, q }),
    [dateFrom, dateTo, q],
  );

  const consumptionUrl = view === "reports"
    ? buildFactoryReportUrl("/factory/production/consumption", filterParams)
    : null;
  const wastageUrl = view === "reports"
    ? buildFactoryReportUrl("/factory/production/wastage", filterParams)
    : null;

  const consRes = useApi<ConsumptionReport>(consumptionUrl);
  const wastRes = useApi<WastageReport>(wastageUrl);

  const consumption = consRes.data;
  const wastage = wastRes.data;

  const consChart = useMemo(
    () => (consumption ? buildConsumptionChartData(consumption.rows, consumption.by_material, 5, ct.second) : { series: [], data: [] }),
    [consumption, ct.second],
  );
  const wastChart = useMemo(
    () => (wastage ? buildWastageChartData(wastage.rows) : []),
    [wastage],
  );

  const modeBar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Toggle<ViewMode>
        value={view}
        onChange={setView}
        label="Factory view"
        testId="factory-mode-tabs"
        options={[
          { value: "reports", label: "Reports (Consumption & Wastage)" },
          { value: "entry", label: "Production entry" },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <LinkButton href="/company/alerts" kind="secondary">
          Alerts
        </LinkButton>
        <LinkButton href="/company/upload" kind="secondary">
          Upload raw materials
        </LinkButton>
      </div>
    </div>
  );

  if (view === "entry") {
    return <ProductionWorkspace role="company_user" topSlot={modeBar} />;
  }

  const loading = (consRes.loading && !consumption) || (wastRes.loading && !wastage);
  const error = downloadErr || consRes.error || wastRes.error;
  const trendInfo = wastage ? trendMeta(wastage.trend) : null;
  const from = dateFrom || wastage?.date_from || consumption?.date_from;
  const to = dateTo || wastage?.date_to || consumption?.date_to;
  const summary = filterSummary(
    { q, group: "overall" },
    from,
    to,
    "Overall",
    new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }),
  );
  const filterFields = (
    <>
      <Field label="From" hint={from ? longDate(from) : undefined}>
        <input
          type="date"
          className={inputCls}
          value={from ?? ""}
          onChange={(e) => setDateFrom(e.target.value)}
          data-testid="filter-from"
        />
      </Field>
      <Field label="To" hint={to ? longDate(to) : undefined}>
        <input
          type="date"
          className={inputCls}
          value={to ?? ""}
          onChange={(e) => setDateTo(e.target.value)}
          data-testid="filter-to"
        />
      </Field>
      <Field label="Search">
        <input
          type="search"
          maxLength={100}
          className={inputCls}
          placeholder="Material name, code, note or status…"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          data-testid="filter-search"
        />
      </Field>
    </>
  );

  async function exportCsv(kind: "consumption" | "wastage") {
    try {
      setDownloadErr(null);
      const endpoint = kind === "consumption" ? "/factory/production/consumption" : "/factory/production/wastage";
      const fromStr = dateFrom || (kind === "consumption" ? consumption?.date_from : wastage?.date_from) || "from";
      const toStr = dateTo || (kind === "consumption" ? consumption?.date_to : wastage?.date_to) || "to";
      const prefix = kind === "consumption" ? "raw-material-consumption" : "production-wastage";
      await download(
        buildFactoryReportUrl(endpoint, { ...filterParams, format: "csv" }),
        `${prefix}_${fromStr}_${toStr}.csv`,
      );
    } catch (err) {
      setDownloadErr((err as Error).message);
    }
  }

  return (
    <Page
      title="Production reports"
      icon="building"
      back={DASH}
      intro="Daily raw material consumption (RPT-01) and production wastage with trend and high-wastage alerts (RPT-02)."
      ready={!loading}
      summary={
        wastage && consumption && (wastage.rows.length > 0 || consumption.rows.length > 0) ? (
          <>
            <p>
              From <b>{shortDate(wastage.date_from)}</b> to <b>{shortDate(wastage.date_to)}</b>, production consumed{" "}
              <b>{num(consumption.total_kg, 2)} kg</b> across <b>{consumption.materials_count}</b> raw material
              {consumption.materials_count === 1 ? "" : "s"}.
            </p>
            <p>
              Average daily wastage is <b>{pct(wastage.avg_wastage_pct, 1)}</b> ({trendInfo?.label.toLowerCase()} trend).{" "}
              {wastage.high_wastage_days > 0 ? (
                <span className="font-semibold text-rose-700">
                  {wastage.high_wastage_days} day{wastage.high_wastage_days === 1 ? "" : "s"} exceeded the{" "}
                  {num(wastage.threshold_pct, 1)}% alert threshold.
                </span>
              ) : (
                <span>No days exceeded the {num(wastage.threshold_pct, 1)}% alert threshold.</span>
              )}
            </p>
          </>
        ) : undefined
      }
    >
      {modeBar}

      <Card>
        <div className="flex flex-wrap items-center gap-3 md:grid md:grid-cols-[auto_auto_minmax(0,1fr)_auto] md:items-start" data-testid="filters">
          <p className="w-full text-[15px] text-slate-700 md:hidden" data-testid="filter-summary">{summary}</p>
          <div className="md:hidden">
            <Button kind="secondary" onClick={() => setSheet(true)} testId="open-filters">Filters</Button>
          </div>
          {!sheet && <div className="hidden md:contents">{filterFields}</div>}
          <div className="md:mt-6">
            <Button
              kind="secondary"
              disabled={!dateFrom && !dateTo && !typed}
              onClick={() => {
                setDateFrom("");
                setDateTo("");
                setTyped("");
                setQ("");
              }}
              testId="filter-reset"
            >
              Reset
            </Button>
          </div>
        </div>
      </Card>
      <Sheet open={sheet} onOpenChange={setSheet} title="Filters" description={summary} testId="filters-sheet">
        <div className="space-y-4">
          {filterFields}
          <Button onClick={() => setSheet(false)}>Show results</Button>
        </div>
      </Sheet>

      {error && (
        <ErrorBox
          error={error}
          onRetry={() => {
            setDownloadErr(null);
            consRes.reload();
            wastRes.reload();
          }}
        />
      )}
      {loading && <Loading what="Loading consumption and wastage reports" />}

      {!loading && wastage && consumption && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="factory-kpis">
            <Stat
              label="Raw material used"
              value={
                <span data-testid="kpi-total-consumption">
                  <Figure value={consumption.total_kg} unit="kg" /> <TagBadge tag={consumption.source_tag} source="Production inputs" />
                </span>
              }
              sub={`${consumption.materials_count} materials · ${consumption.days_count} days`}
            />
            <Stat
              label="Average wastage"
              status={statusFor(wastage.avg_wastage_pct, { problem: wastage.threshold_pct }, "lower")}
              value={
                <span data-testid="kpi-avg-wastage">
                  <Figure value={wastage.avg_wastage_pct} unit="pct" /> <TagBadge tag={wastage.source_tag} source="Production days" />
                </span>
              }
              sub={`Total wastage: ${num(wastage.total_wastage_kg, 2)} kg`}
            />
            <Stat
              label="Wastage trend"
              value={
                trendInfo && (
                  <span
                    data-testid="wastage-trend-badge"
                    data-trend={wastage.trend}
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-sm font-semibold ring-1 ring-inset ${trendInfo.badgeClass}`}
                  >
                    {trendInfo.label}
                  </span>
                )
              }
              sub={trendInfo?.description}
            />
            <Stat
              label="High-wastage days"
              status={statusFor(wastage.high_wastage_days, { problem: 0 }, "lower")}
              value={
                <span
                  data-testid="kpi-high-wastage-days"
                  className={wastage.high_wastage_days > 0 ? "text-rose-700" : ""}
                >
                  <Figure value={wastage.high_wastage_days} unit="count" />
                </span>
              }
              sub={
                <span>
                  Threshold &gt; {num(wastage.threshold_pct, 1)}%
                  <TagBadge
                    tag={wastage.threshold_tag}
                    source="config/erp.yaml wastage_threshold_pct"
                  />
                  {wastage.data_error_days > 0 && (
                    <span className="ml-1 font-medium text-amber-800">
                      · {wastage.data_error_days} data error{wastage.data_error_days === 1 ? "" : "s"}
                    </span>
                  )}
                </span>
              }
            />
          </div>

          {/* RPT-02: Daily wastage kg, %, trend, and alert highlights */}
          <Card
            title="Daily wastage & trend (RPT-02)"
            aside={
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Alert threshold: &gt; {num(wastage.threshold_pct, 1)}%
                  <TagBadge tag={wastage.threshold_tag} source="config/erp.yaml wastage_threshold_pct" />
                </span>
                <Button
                  kind="secondary"
                  disabled={!wastage.rows.length}
                  onClick={() => exportCsv("wastage")}
                  testId="export-wastage-csv"
                >
                  Export CSV
                </Button>
              </div>
            }
          >
            {wastage.data_error_days > 0 && (
              <div className="mb-3">
                <Notice kind="warn">
                  {wastage.data_error_days} day{wastage.data_error_days === 1 ? " has" : "s have"} finished goods kg
                  higher than raw material kg. These are flagged as <b>Data error</b> rather than negative wastage.
                  Review the daily entry.
                </Notice>
              </div>
            )}

            {wastage.rows.length === 0 ? (
              <Empty
                title="No production wastage data in this period"
                action={
                  <Button onClick={() => setView("entry")}>Enter daily production</Button>
                }
              >
                Try widening the date range, clearing the search, or recording today&apos;s production.
              </Empty>
            ) : (
              <div className="space-y-4">
                <div className="h-64 w-full min-w-0" data-testid="wastage-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={wastChart} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                      <CartesianGrid {...grid(ct)} />
                      <XAxis dataKey="day" tickFormatter={shortDate} minTickGap={20} {...axis(ct)} />
                      <YAxis width={45} unit="%" domain={[0, "auto"]} {...axis(ct)} axisLine={false} />
                      <Tooltip
                        {...tooltip(ct)}
                        labelFormatter={(l) => longDate(String(l))}
                        formatter={(v: unknown) => (v == null ? "Data error / N/A" : pct(Number(v), 1))}
                      />
                      <ReferenceLine
                        y={wastage.threshold_pct}
                        stroke={ct.problem}
                        strokeDasharray="4 4"
                        label={{ value: `${wastage.threshold_pct}% threshold`, fill: ct.problem, fontSize: 12, position: "insideTopRight" }}
                      />
                      <Line
                        type="monotone"
                        dataKey="wastage_pct"
                        name="Wastage %"
                        stroke={ct.main}
                        strokeWidth={2}
                        connectNulls={false}
                        dot={<WastageDot ct={ct} />}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                <div className="max-h-[75vh] overflow-auto" data-testid="wastage-table">
                  <table className="min-w-full text-sm tabular-nums">
                    <thead>
                      <tr className="text-[13px] text-slate-600">
                        <th scope="col" className="sticky top-0 left-0 z-[3] whitespace-nowrap bg-white px-2 py-2 text-left font-medium shadow-[inset_0_-1px_0_var(--color-line)] sm:left-auto sm:z-[2]">Date</th>
                        <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white px-2 py-2 text-right font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Input (kg)</th>
                        <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white px-2 py-2 text-right font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Output (kg)</th>
                        <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white px-2 py-2 text-right font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Wastage (kg)</th>
                        <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white px-2 py-2 text-right font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Wastage %</th>
                        <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white px-2 py-2 text-left font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Status</th>
                        <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white px-2 py-2 text-left font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wastage.rows.map((r) => {
                        const st = wastageStatus(r);
                        const pinBg = r.data_error ? "bg-amber-50" : r.high_wastage ? "bg-rose-50" : "bg-white";
                        return (
                          <tr
                            key={r.day}
                            data-testid={`wastage-row-${r.day}`}
                            data-status={st.kind}
                            className={`border-b border-slate-100 align-top last:border-0 ${st.rowClass}`}
                          >
                            <td className={`sticky left-0 z-[1] whitespace-nowrap px-2 py-2 font-medium text-slate-900 sm:static ${pinBg}`}>
                              {longDate(r.day)}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{num(r.input_kg, 2)}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{num(r.output_kg, 2)}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                              {r.data_error || r.wastage_kg == null ? "–" : `${num(r.wastage_kg, 2)} kg`}
                            </td>
                            <td
                              className={`whitespace-nowrap px-2 py-2 text-right tabular-nums ${
                                r.high_wastage ? "font-semibold text-rose-700" : ""
                              }`}
                            >
                              {r.data_error ? "–" : pct(r.wastage_pct, 1)}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2">
                              <StatusPill status={PILL[st.kind]} label={st.label} testId={`status-${st.kind}`} />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2">
                              <TagBadge tag={r.source_tag} source="Daily production log" date={r.day} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="font-semibold text-slate-900">
                        <td className="sticky bottom-0 left-0 z-[3] whitespace-nowrap bg-slate-50 px-2 py-2 shadow-[inset_0_1px_0_var(--color-line)] sm:left-auto sm:z-[2]">Total</td>
                        <td className="sticky bottom-0 z-[2] whitespace-nowrap bg-slate-50 px-2 py-2 text-right tabular-nums shadow-[inset_0_1px_0_var(--color-line)]">{num(wastage.total_input_kg, 2)}</td>
                        <td className="sticky bottom-0 z-[2] whitespace-nowrap bg-slate-50 px-2 py-2 text-right tabular-nums shadow-[inset_0_1px_0_var(--color-line)]">{num(wastage.total_output_kg, 2)}</td>
                        <td className="sticky bottom-0 z-[2] whitespace-nowrap bg-slate-50 px-2 py-2 text-right tabular-nums shadow-[inset_0_1px_0_var(--color-line)]">{num(wastage.total_wastage_kg, 2)} kg</td>
                        <td className="sticky bottom-0 z-[2] whitespace-nowrap bg-slate-50 px-2 py-2 text-right tabular-nums shadow-[inset_0_1px_0_var(--color-line)]">{pct(wastage.avg_wastage_pct, 1)}</td>
                        <td className="sticky bottom-0 z-[2] whitespace-nowrap bg-slate-50 px-2 py-2 shadow-[inset_0_1px_0_var(--color-line)]" />
                        <td className="sticky bottom-0 z-[2] whitespace-nowrap bg-slate-50 px-2 py-2 shadow-[inset_0_1px_0_var(--color-line)]">
                          <TagBadge tag={wastage.source_tag} source="Production days" />
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </Card>

          {/* RPT-01: Daily raw material consumption */}
          <Card
            title="Daily raw material consumption (RPT-01)"
            aside={
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {consumption.materials_count} material{consumption.materials_count === 1 ? "" : "s"} ·{" "}
                  {num(consumption.total_kg, 2)} kg total
                </span>
                <Button
                  kind="secondary"
                  disabled={!consumption.rows.length}
                  onClick={() => exportCsv("consumption")}
                  testId="export-consumption-csv"
                >
                  Export CSV
                </Button>
              </div>
            }
          >
            {consumption.rows.length === 0 ? (
              <Empty
                title="No raw material consumption in this period"
                action={
                  <Button kind="secondary" onClick={() => setView("entry")}>Enter daily production</Button>
                }
              >
                No raw material lines match the selected dates and search filter.
              </Empty>
            ) : (
              <div className="space-y-4">
                <div className="h-72 w-full min-w-0" data-testid="consumption-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={consChart.data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                      <CartesianGrid {...grid(ct)} />
                      <XAxis dataKey="day" tickFormatter={shortDate} minTickGap={20} {...axis(ct)} />
                      <YAxis width={52} tickFormatter={(v) => num(Number(v))} {...axis(ct)} axisLine={false} />
                      <Tooltip
                        {...tooltip(ct)}
                        labelFormatter={(l) => longDate(String(l))}
                        formatter={(v: unknown) => `${num(Number(v), 2)} kg`}
                      />
                      <Legend />
                      {consChart.series.map((s) => (
                        <Bar
                          key={s.key}
                          dataKey={s.key}
                          name={s.name}
                          stackId="rm"
                          fill={s.color}
                          isAnimationActive={false}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {consumption.by_material.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" data-testid="material-totals">
                    {consumption.by_material.slice(0, 8).map((m) => (
                      <div
                        key={m.raw_material_id}
                        className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                      >
                        <div className="truncate font-medium text-slate-900" title={m.name}>
                          {m.name}
                        </div>
                        <div className="mt-0.5 text-slate-700 tabular-nums">
                          {num(m.total_kg, 2)} {m.unit}
                          <TagBadge tag={m.source_tag} source="Production inputs" />
                        </div>
                        <div className="text-xs text-slate-600">
                          {m.code ? `${m.code} · ` : ""}{m.days} day{m.days === 1 ? "" : "s"}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <Table
                  testId="consumption-table"
                  head={["Date", "Code", "Raw material", "Consumed", "Source"]}
                  align={["left", "left", "left", "right", "left"]}
                  foot={[
                    "Total",
                    "",
                    `${consumption.materials_count} material${consumption.materials_count === 1 ? "" : "s"}`,
                    `${num(consumption.total_kg, 2)} kg`,
                    <TagBadge key="t" tag={consumption.source_tag} source="Production inputs" />,
                  ]}
                  rows={consumption.rows.map((r) => [
                    <span key="d" className="whitespace-nowrap font-medium text-slate-900">
                      {longDate(r.day)}
                    </span>,
                    <span key="c" className="font-mono text-xs text-slate-600">
                      {r.code || "–"}
                    </span>,
                    <span key="n" className="font-medium text-slate-900">
                      {r.name}
                    </span>,
                    <span key="k" className="whitespace-nowrap tabular-nums">
                      {num(r.kg, 2)} {r.unit}
                    </span>,
                    <TagBadge key="t" tag={r.source_tag} source="Daily production log" date={r.day} />,
                  ])}
                />
              </div>
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}
