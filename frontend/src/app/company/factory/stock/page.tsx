"use client";
import { useEffect, useState } from "react";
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
  Loading,
  Notice,
  Page,
  Select,
  Stat,
  Table,
  Toggle,
  inputCls,
} from "@/components/ui";
import { api, download } from "@/lib/api";
import { longDate, shortDate } from "@/lib/format";
import { filterSummary } from "@/lib/report";
import { statusFor } from "@/lib/status";
import {
  ADJUSTMENT_KINDS,
  filterDailyByProduct,
  formatCartons,
  formatDaysOfCover,
  formatDeliveryRate,
  formatHoldingCost,
  ledgerCsvFilename,
  ledgerPath,
  ledgerSummaryText,
  validateAdjustmentForm,
  type AdjustmentKind,
  type AdjustmentsResponse,
  type LedgerResponse,
} from "@/lib/stockLedger";
import { useApi } from "@/lib/useApi";

const KIND_LABEL: Record<AdjustmentKind, string> = {
  opening: "Opening",
  damaged: "Damaged",
  count: "Stock count",
};

export default function CompanyFactoryStockPage() {
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [view, setView] = useState<"summary" | "daily">("summary");
  const [dailyProductId, setDailyProductId] = useState<number>(0);
  const [sheet, setSheet] = useState(false);

  // Adjustment form state
  const [adjDay, setAdjDay] = useState<string>("");
  const [adjProductId, setAdjProductId] = useState<number>(0);
  const [adjKind, setAdjKind] = useState<AdjustmentKind>("damaged");
  const [adjCartons, setAdjCartons] = useState<string>("");
  const [adjNote, setAdjNote] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ((prev) => (prev === typed ? prev : typed)), 300);
    return () => clearTimeout(t);
  }, [typed]);

  const path = ledgerPath({
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    q,
  });
  const ledgerReq = useApi<LedgerResponse>(path);
  const adjReq = useApi<AdjustmentsResponse>("/factory/stock/adjustments?limit=30");

  // Guard against generic mock arrays (e.g., shell smoke tests)
  const rawLedger = ledgerReq.data;
  const ledger = rawLedger && typeof rawLedger === "object" && Array.isArray(rawLedger.summary) ? rawLedger : undefined;
  const rawAdj = adjReq.data;
  const adjustments = rawAdj && typeof rawAdj === "object" && Array.isArray(rawAdj.items) ? rawAdj.items : [];
  const products = ledger?.products ?? (rawAdj && typeof rawAdj === "object" && Array.isArray(rawAdj.products) ? rawAdj.products : []);

  const firstProductId = products[0]?.id ?? 0;

  useEffect(() => {
    if (ledger?.date_to && !adjDay) setAdjDay(ledger.date_to);
  }, [ledger?.date_to, adjDay]);

  useEffect(() => {
    if (firstProductId > 0 && adjProductId === 0) setAdjProductId(firstProductId);
  }, [firstProductId, adjProductId]);

  const totals = ledger?.totals;
  const summaryRows = ledger?.summary ?? [];
  const dailyRows = filterDailyByProduct(ledger?.daily ?? [], dailyProductId);
  const warnings = ledger?.warnings ?? [];
  const from = dateFrom || ledger?.date_from;
  const to = dateTo || ledger?.date_to;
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
        />
      </Field>
      <Field label="To" hint={to ? longDate(to) : undefined}>
        <input
          type="date"
          className={inputCls}
          value={to ?? ""}
          onChange={(e) => setDateTo(e.target.value)}
        />
      </Field>
      <Field label="Search">
        <input
          type="search"
          maxLength={100}
          className={inputCls}
          placeholder="Product name or SKU"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      </Field>
    </>
  );

  async function handleExportCsv() {
    try {
      setExportError(null);
      const csvUrl = ledgerPath({
        date_from: dateFrom || ledger?.date_from,
        date_to: dateTo || ledger?.date_to,
        q,
        format: "csv",
      });
      await download(csvUrl, ledgerCsvFilename(ledger?.date_from, ledger?.date_to));
    } catch (e) {
      setExportError((e as Error).message);
    }
  }

  async function handleAddAdjustment(e: React.FormEvent) {
    e.preventDefault();
    const err = validateAdjustmentForm({
      day: adjDay,
      product_id: adjProductId,
      kind: adjKind,
      cartons: adjCartons,
    });
    if (err) {
      setFormError(err);
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      await api("/factory/stock/adjustments", {
        method: "POST",
        json: {
          day: adjDay,
          product_id: adjProductId,
          kind: adjKind,
          cartons: Number(adjCartons),
          note: adjNote.trim() || null,
        },
      });
      setAdjCartons("");
      setAdjNote("");
      ledgerReq.reload();
      adjReq.reload();
    } catch (errApi) {
      setFormError((errApi as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteAdjustment(id: number) {
    setDeletingId(id);
    setFormError(null);
    try {
      await api(`/factory/stock/adjustments/${id}`, { method: "DELETE" });
      ledgerReq.reload();
      adjReq.reload();
    } catch (errApi) {
      setFormError((errApi as Error).message);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Page
      title="Company stock"
      intro="Opening, produced, delivered, damaged, returned and closing stock in cartons, plus delivery rate, days of cover and monthly holding cost."
      icon="box"
      back={DASH}
      ready={!!ledger}
      summary={totals ? ledgerSummaryText(totals) : undefined}
    >
      <Card>
        <div className="flex flex-wrap items-center gap-3 md:grid md:grid-cols-[auto_auto_1fr_auto] md:items-start" data-testid="filters">
          <p className="w-full text-[15px] text-slate-700 md:hidden" data-testid="filter-summary">{summary}</p>
          <div className="md:hidden">
            <Button kind="secondary" onClick={() => setSheet(true)} testId="open-filters">Filters</Button>
          </div>
          {!sheet && <div className="hidden md:contents">{filterFields}</div>}
          <div className="md:mt-6">
            <Button
              kind="secondary"
              onClick={handleExportCsv}
              disabled={!summaryRows.length}
              testId="export-csv"
            >
              Export CSV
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

      {(exportError ?? ledgerReq.error) && (
        <ErrorBox
          error={(exportError ?? ledgerReq.error)!}
          onRetry={exportError ? handleExportCsv : ledgerReq.reload}
        />
      )}
      {!ledger && !ledgerReq.error && ledgerReq.loading && <Loading what="Loading company stock ledger" />}

      {totals && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="stock-stats">
          <Stat
            label="Produced"
            value={<span className="tabular-nums">{formatCartons(totals.produced)} ctn</span>}
            sub={<TagBadge tag={totals.source_tag} source="Production outputs" />}
          />
          <Stat
            label="Delivered"
            value={<span className="tabular-nums">{formatCartons(totals.delivered)} ctn</span>}
            sub={<TagBadge tag={totals.source_tag} source="Dealer liftings" />}
          />
          <Stat
            label="Delivery rate"
            value={<span className="tabular-nums" data-testid="delivery-rate">{formatDeliveryRate(totals.delivery_rate_pct)}</span>}
            sub={<TagBadge tag={totals.source_tag} source="Delivered / produced" />}
          />
          <Stat
            label="Closing stock"
            value={<span className="tabular-nums">{formatCartons(totals.closing)} ctn</span>}
            sub={<TagBadge tag={totals.source_tag} source="Derived stock ledger" />}
          />
          <Stat
            label="Damaged"
            value={<span className="tabular-nums">{formatCartons(totals.damaged)} ctn</span>}
            sub={<TagBadge tag={totals.source_tag} source="Stock adjustments" />}
          />
          <Stat
            label="At run-out risk"
            status={statusFor(totals.at_risk_count ?? 0, { problem: 0 }, "lower")}
            value={
              <span
                className="tabular-nums"
                data-testid="at-risk-count"
              >
                <Figure value={totals.at_risk_count ?? 0} unit="count" />
              </span>
            }
            sub={
              <>
                Under {totals.lead_days ?? 4}d lead time
                <TagBadge tag={totals.risk_tag ?? "estimated"} source="28-day average lifting" />
              </>
            }
          />
          <Stat
            label="Monthly holding cost"
            value={
              <span className="tabular-nums" data-testid="monthly-holding-cost">
                <Figure value={totals.total_monthly_holding_cost ?? null} unit="bdt" />
              </span>
            }
            sub={
              <>
                At {totals.holding_pct_year ?? 23.5}%/yr
                <TagBadge tag={totals.risk_tag ?? "estimated"} source="Capital, storage & shrinkage rate" />
              </>
            }
          />
        </div>
      )}

      {warnings.length > 0 && (
        <Notice kind="warn">
          <div className="font-semibold" data-testid="case-size-warnings">
            Returned pieces could not be converted to cartons for {warnings.length} product{warnings.length === 1 ? "" : "s"}:
          </div>
          <ul className="mt-1 list-disc pl-5">
            {warnings.map((w) => (
              <li key={w.product_id}>
                <span className="font-medium">{w.name}</span> ({w.sku}): {formatCartons(w.returned_pieces)} pcs returned. {w.message}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      {ledger && !ledgerReq.error && (
        <Card
          title="Stock ledger (cartons)"
          aside={
            <Toggle<"summary" | "daily">
              value={view}
              onChange={setView}
              label="Ledger view"
              testId="ledger-view"
              options={[
                { value: "summary", label: "By product" },
                { value: "daily", label: "Daily breakdown" },
              ]}
            />
          }
        >
          {view === "summary" ? (
            summaryRows.length === 0 ? (
              <Empty title="No stock rows to show">
                Add products, production entries, liftings or opening stock adjustments to see the ledger.
              </Empty>
            ) : (
              <Table
                testId="ledger-table"
                head={[
                  "Product",
                  "Opening",
                  "Produced",
                  "Sold / Delivered",
                  "Damaged",
                  "Returned",
                  "Closing",
                  "Delivery rate",
                  "Days of cover",
                  "Holding cost / mo",
                  "Source",
                ]}
                align={["left", "right", "right", "right", "right", "right", "right", "right", "right", "right", "left"]}
                foot={
                  totals
                    ? [
                        "Total",
                        formatCartons(totals.opening),
                        formatCartons(totals.produced),
                        formatCartons(totals.delivered),
                        formatCartons(totals.damaged),
                        formatCartons(totals.returned),
                        formatCartons(totals.closing),
                        formatDeliveryRate(totals.delivery_rate_pct),
                        totals.at_risk_count ? `${totals.at_risk_count} at risk` : "–",
                        formatHoldingCost(totals.total_monthly_holding_cost),
                        <TagBadge key="t" tag={totals.source_tag} source="Company stock ledger" />,
                      ]
                    : undefined
                }
                rows={summaryRows.map((r) => [
                  <div key="p" className="min-w-36">
                    <div className="font-medium text-slate-900">{r.product}</div>
                    <div className="text-xs text-slate-500">{r.sku}</div>
                  </div>,
                  <span key="o" className="whitespace-nowrap tabular-nums">{formatCartons(r.opening)}</span>,
                  <span key="pr" className="whitespace-nowrap tabular-nums">{formatCartons(r.produced)}</span>,
                  <span key="d" className="whitespace-nowrap tabular-nums">{formatCartons(r.delivered)}</span>,
                  <span key="dm" className="whitespace-nowrap tabular-nums">{formatCartons(r.damaged)}</span>,
                  <span key="rt" className="whitespace-nowrap tabular-nums">
                    {r.returned == null ? <span className="text-amber-700" title="Missing case_size">Missing pack size</span> : formatCartons(r.returned)}
                  </span>,
                  <span key="cl" className="whitespace-nowrap font-semibold tabular-nums">{formatCartons(r.closing)}</span>,
                  <span key="dr" className="whitespace-nowrap tabular-nums">{formatDeliveryRate(r.delivery_rate_pct)}</span>,
                  <span key="doc" className="whitespace-nowrap tabular-nums">
                    {r.runout_risk ? (
                      <StatusPill status="problem" label={`${formatDaysOfCover(r.days_of_cover, r.cover_status)} · At risk`} testId={`runout-risk-${r.product_id}`} />
                    ) : (
                      <span className={r.cover_status === "no_recent_lifting" ? "text-slate-500" : ""}>
                        {formatDaysOfCover(r.days_of_cover, r.cover_status)}
                      </span>
                    )}
                    <TagBadge tag={r.risk_tag ?? "estimated"} source="28-day average lifting" />
                  </span>,
                  <span key="hc" className="whitespace-nowrap tabular-nums">
                    {r.monthly_holding_cost == null ? (
                      <span className="text-slate-500" title="Missing unit cost or pack size">–</span>
                    ) : (
                      <>
                        {formatHoldingCost(r.monthly_holding_cost)}
                        <TagBadge tag={r.risk_tag ?? "estimated"} source="Closing stock × carton cost × holding % / 12" />
                      </>
                    )}
                  </span>,
                  <TagBadge key="t" tag={r.source_tag} source="Company stock ledger" />,
                ])}
              />
            )
          ) : (
            <div className="space-y-3">
              {products.length > 1 && (
                <div className="max-w-xs">
                  <Select<number>
                    label="Filter product"
                    value={dailyProductId}
                    onChange={setDailyProductId}
                    testId="daily-product-filter"
                    options={[
                      { value: 0, label: "All active products" },
                      ...products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` })),
                    ]}
                  />
                </div>
              )}
              {dailyRows.length === 0 ? (
                <Empty title="No daily movements">No stock movements or balances in this date range.</Empty>
              ) : (
                <Table
                  testId="daily-table"
                  head={["Day", "Product", "Opening", "Produced", "Sold", "Damaged", "Returned", "Closing", "Source"]}
                  align={["left", "left", "right", "right", "right", "right", "right", "right", "left"]}
                  rows={dailyRows.map((r) => [
                    <span key="dy" className="whitespace-nowrap">{shortDate(r.day)}</span>,
                    <span key="pr" className="font-medium text-slate-900">{r.product}</span>,
                    <span key="op" className="whitespace-nowrap tabular-nums">{formatCartons(r.opening)}</span>,
                    <span key="pd" className="whitespace-nowrap tabular-nums">{formatCartons(r.produced)}</span>,
                    <span key="sl" className="whitespace-nowrap tabular-nums">{formatCartons(r.sold)}</span>,
                    <span key="dm" className="whitespace-nowrap tabular-nums">{formatCartons(r.damaged)}</span>,
                    <span key="rt" className="whitespace-nowrap tabular-nums">
                      {r.returned == null ? <span className="text-amber-700">Missing pack size</span> : formatCartons(r.returned)}
                    </span>,
                    <span key="cl" className="whitespace-nowrap font-semibold tabular-nums">
                      {formatCartons(r.closing)}
                      {r.count_reset && <span className="ml-1 rounded bg-sky-100 px-1.5 py-0.5 text-xs font-medium text-sky-800">count</span>}
                    </span>,
                    <TagBadge key="tg" tag={r.source_tag} source="Daily stock ledger" />,
                  ])}
                />
              )}
            </div>
          )}
        </Card>
      )}

      <Card title="Record opening, damaged or stock count">
        {formError && <div className="mb-3"><ErrorBox error={formError} /></div>}
        <form onSubmit={handleAddAdjustment} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6" data-testid="adjustment-form">
          <Field label="Date" hint={adjDay ? longDate(adjDay) : undefined}>
            <input
              type="date"
              className={inputCls}
              value={adjDay}
              onChange={(e) => setAdjDay(e.target.value)}
              data-testid="adj-day"
            />
          </Field>
          <div className="lg:col-span-2">
            <Select<number>
              label="Product"
              value={adjProductId}
              onChange={setAdjProductId}
              disabled={!products.length}
              testId="adj-product"
              options={
                products.length
                  ? products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }))
                  : [{ value: 0, label: "No products yet" }]
              }
            />
          </div>
          <Select<AdjustmentKind>
            label="Type"
            value={adjKind}
            onChange={setAdjKind}
            testId="adj-kind"
            options={ADJUSTMENT_KINDS}
          />
          <Field label="Cartons">
            <input
              type="number"
              min="0"
              step="0.001"
              className={inputCls}
              placeholder="e.g. 10"
              value={adjCartons}
              onChange={(e) => setAdjCartons(e.target.value)}
              data-testid="adj-cartons"
            />
          </Field>
          <Field label="Note (optional)">
            <input
              type="text"
              maxLength={500}
              className={inputCls}
              placeholder="Reason"
              value={adjNote}
              onChange={(e) => setAdjNote(e.target.value)}
              data-testid="adj-note"
            />
          </Field>
          <div className="sm:col-span-2 lg:col-span-6 flex justify-end">
            <Button type="submit" disabled={saving || !products.length} testId="adj-submit">
              {saving ? "Saving…" : "Save adjustment"}
            </Button>
          </div>
        </form>

        {adjustments.length > 0 && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <h3 className="mb-2 text-sm font-semibold text-slate-800">Recent stock adjustments</h3>
            <Table
              testId="adjustments-table"
              head={["Day", "Product", "Type", "Cartons", "Note", "Source", ""]}
              align={["left", "left", "left", "right", "left", "left", "right"]}
              rows={adjustments.map((a) => [
                <span key="d" className="whitespace-nowrap">{shortDate(a.day)}</span>,
                <span key="p" className="font-medium text-slate-900">{a.product}</span>,
                <span key="k" className="whitespace-nowrap">{KIND_LABEL[a.kind]}</span>,
                <span key="c" className="whitespace-nowrap tabular-nums">{formatCartons(a.cartons)}</span>,
                <span key="n" className="text-slate-600">{a.note ?? "–"}</span>,
                <TagBadge key="t" tag={a.source_tag} source="Stock adjustments" />,
                <Button
                  key="del"
                  kind="secondary"
                  disabled={deletingId === a.id}
                  onClick={() => handleDeleteAdjustment(a.id)}
                  testId={`delete-adj-${a.id}`}
                >
                  Delete
                </Button>,
              ])}
            />
          </div>
        )}
      </Card>
    </Page>
  );
}
