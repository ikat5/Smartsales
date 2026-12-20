"use client";
import { useEffect, useState } from "react";
import { download } from "@/lib/api";
import { GROUPS, cellText, filterSummary, isNumeric, reportPath, type Filters, type GroupOption, type ReportData, type StatusRule } from "@/lib/report";
import { useApi } from "@/lib/useApi";
import type { IconName } from "./Icon";
import { StatusPill } from "./kit/status-pill";
import { Sheet } from "./kit/sheet";
import { TagBadge } from "./Tag";
import { longDate } from "@/lib/format";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Select, Table, inputCls } from "./ui";

function RowPill({ look }: { look: ReturnType<StatusRule> }) {
  return look ? <StatusPill status={look.status} label={look.label} /> : <span className="text-slate-500">–</span>;
}

/**
 * A report made with the backend's app/report_frame.py: dates, search, grouping, table and CSV.
 * `children` gets the loaded report, for a lane's own summary or chart above the table.
 * `group` is the grouping shown first; null hides the choice, for a report that has one fixed grouping.
 * `status` adds a Status column: a word, icon and colour per row (StatusPill), decided by the lane's rule.
 * Below 768 px the filters collapse into one sentence and open in a bottom sheet.
 */
export function ReportPage({ title, intro, icon, endpoint, group = "overall", groups, back, status, children }: { title: string; intro?: string; icon?: IconName; endpoint: string; group?: string | null; groups?: GroupOption[]; back?: { href: string; label: string }; status?: StatusRule; children?: (data: ReportData) => React.ReactNode }) {
  const [filters, setFilters] = useState<Filters>({ q: "", group: group ?? "overall" });
  const [typed, setTyped] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [shown, setShown] = useState<ReportData>(); // the last report stays on screen while the next one loads
  const [sheet, setSheet] = useState(false);
  const { data, error, loading, reload } = useApi<ReportData>(reportPath(endpoint, filters));
  useEffect(() => { if (data) setShown(data); }, [data]);
  useEffect(() => { // search when the typing stops
    const t = setTimeout(() => setFilters((f) => (f.q === typed ? f : { ...f, q: typed })), 300);
    return () => clearTimeout(t);
  }, [typed]);

  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change }));
  const report = data ?? shown;
  async function exportCsv() {
    try {
      setFailed(null);
      await download(reportPath(endpoint, filters, "csv"), `${endpoint.split("/").pop()}_${filters.group}_${report?.date_from}_${report?.date_to}.csv`);
    } catch (e) {
      setFailed((e as Error).message);
    }
  }

  const from = filters.date_from ?? report?.date_from, to = filters.date_to ?? report?.date_to;
  const summary = filterSummary(filters, from, to, (groups ?? GROUPS).find((g) => g.value === filters.group)?.label ?? filters.group, new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }));
  const fields = (
    <>
      <Field label="From" hint={from ? longDate(from) : undefined}><input type="date" className={inputCls} value={from ?? ""} onChange={(e) => set({ date_from: e.target.value || undefined })} /></Field>
      <Field label="To" hint={to ? longDate(to) : undefined}><input type="date" className={inputCls} value={to ?? ""} onChange={(e) => set({ date_to: e.target.value || undefined })} /></Field>
      <Field label="Search"><input type="search" maxLength={100} className={inputCls} placeholder="Name, mobile or product" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
      {group && <Select<string> label="Group by" value={filters.group} onChange={(g) => set({ group: g })} options={groups ?? GROUPS} testId="group" />}
    </>
  );

  return (
    <Page title={title} intro={intro} icon={icon} back={back} ready={!!data}>
      <Card>
        <div className={`flex flex-wrap items-center gap-3 md:grid ${group ? "md:grid-cols-[auto_auto_1fr_auto_auto]" : "md:grid-cols-[auto_auto_1fr_auto]"} md:items-start`} data-testid="filters">
          <p className="w-full text-[15px] text-slate-700 md:hidden" data-testid="filter-summary">{summary}</p>
          <div className="md:hidden">
            <Button kind="secondary" onClick={() => setSheet(true)} testId="open-filters">Filters</Button>
          </div>
          {!sheet && <div className="hidden md:contents">{fields}</div>}
          <div className="md:mt-6">
            <Button kind="secondary" onClick={exportCsv} disabled={!report?.rows.length} testId="export-csv">Export CSV</Button>
          </div>
        </div>
      </Card>
      <Sheet open={sheet} onOpenChange={setSheet} title="Filters" description={summary} testId="filters-sheet">
        <div className="space-y-4">{fields}<Button onClick={() => setSheet(false)}>Show results</Button></div>
      </Sheet>
      {(failed ?? error) && <ErrorBox error={(failed ?? error)!} onRetry={failed ? exportCsv : reload} />}
      {!report && !error && <Loading what="Loading the report" />}
      {report && !error && (
        <div className={loading ? "space-y-5 opacity-60" : "space-y-5"} aria-busy={loading}>
          {children?.(report)}
          {report.rows.length === 0 ? (
            <Empty title="Nothing to show">No rows for these dates and this search. Try a longer period or clear the search.</Empty>
          ) : (
            <Card>
              <Table
                testId="report-table"
                head={[...report.columns.map((c) => c.label), ...(status ? ["Status"] : []), "Source"]}
                align={[...report.columns.map((c) => (isNumeric(c) ? "right" as const : "left" as const)), ...(status ? ["left" as const] : []), "left"]}
                rows={report.rows.map((r) => [
                  ...report.columns.map((c) => <span key={c.key} className={c.kind === "text" ? undefined : `whitespace-nowrap ${isNumeric(c) ? "tabular-nums" : ""}`}>{cellText(c.kind, r[c.key])}</span>),
                  ...(status ? [<RowPill key="status" look={status(r)} />] : []),
                  <TagBadge key="tag" tag={r.source_tag} source={title} />,
                ])}
              />
            </Card>
          )}
        </div>
      )}
    </Page>
  );
}
