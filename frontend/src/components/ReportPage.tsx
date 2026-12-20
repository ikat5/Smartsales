"use client";
import { useEffect, useState } from "react";
import { download } from "@/lib/api";
import { GROUPS, cellText, isNumeric, reportPath, type Filters, type GroupOption, type ReportData } from "@/lib/report";
import { useApi } from "@/lib/useApi";
import type { IconName } from "./Icon";
import { TagBadge } from "./Tag";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Select, Table, inputCls } from "./ui";

/**
 * A report made with the backend's app/report_frame.py: dates, search, grouping, table and CSV.
 * `children` gets the loaded report, for a lane's own summary or chart above the table.
 * `group` is the grouping shown first; null hides the choice, for a report that has one fixed grouping.
 */
export function ReportPage({ title, intro, icon, endpoint, group = "overall", groups, back, children }: { title: string; intro?: string; icon?: IconName; endpoint: string; group?: string | null; groups?: GroupOption[]; back?: { href: string; label: string }; children?: (data: ReportData) => React.ReactNode }) {
  const [filters, setFilters] = useState<Filters>({ q: "", group: group ?? "overall" });
  const [typed, setTyped] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [shown, setShown] = useState<ReportData>(); // the last report stays on screen while the next one loads
  const { data, error, loading } = useApi<ReportData>(reportPath(endpoint, filters));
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

  return (
    <Page title={title} intro={intro} icon={icon} back={back} ready={!!data}>
      <Card>
        <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[auto_auto_1fr_auto_auto]">
          <Field label="From"><input type="date" className={inputCls} value={filters.date_from ?? report?.date_from ?? ""} onChange={(e) => set({ date_from: e.target.value || undefined })} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={filters.date_to ?? report?.date_to ?? ""} onChange={(e) => set({ date_to: e.target.value || undefined })} /></Field>
          <div className="col-span-2 lg:col-span-1"><Field label="Search"><input type="search" maxLength={100} className={inputCls} placeholder="Name, mobile or product" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field></div>
          {group && <Select<string> label="Group by" value={filters.group} onChange={(g) => set({ group: g })} options={groups ?? GROUPS} testId="group" />}
          <Button kind="secondary" onClick={exportCsv} disabled={!report?.rows.length} testId="export-csv">Export CSV</Button>
        </div>
      </Card>
      {(failed ?? error) && <ErrorBox error={(failed ?? error)!} />}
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
                head={[...report.columns.map((c) => c.label), "Source"]}
                rows={report.rows.map((r) => [
                  ...report.columns.map((c) => <span key={c.key} className={c.kind === "text" ? undefined : `whitespace-nowrap ${isNumeric(c) ? "tabular-nums" : ""}`}>{cellText(c.kind, r[c.key])}</span>),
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
