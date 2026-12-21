import { Icon } from "@/components/Icon";
import { Table } from "@/components/ui";
import { num } from "@/lib/format";
import { explainIssue, hasProblems, summarize, type Report } from "@/lib/upload";
import { Figure } from "./figure";
import { StatusPill } from "./status-pill";

const ORDER = { error: 0, warning: 1 } as Record<string, number>;

/** The check of one file in plain words: counts, then every problem with its exact lines and column and how to fix it. */
export function QualityReport({ report: r }: { report: Report }) {
  const s = summarize(r);
  const bad = hasProblems(r);
  const issues = [...r.issues].sort((a, b) => (ORDER[a.severity] ?? 2) - (ORDER[b.severity] ?? 2));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
        <StatusPill status={bad ? "problem" : s.warning ? "watch" : "good"} label={bad ? "Fix before saving" : s.warning ? "Ready, with notes" : "Ready to save"} />
        <span className="tabular-nums">{num(r.rows_in)} rows in the file</span>
        {!!r.rows_duplicate && <span className="tabular-nums text-slate-700">{num(r.rows_duplicate)} of the errors are duplicates</span>}
        {r.forecast_blocked != null && <span className="text-slate-700">Forecast: {r.forecast_blocked ? <b className="text-problem-700">blocked (under 6 weeks)</b> : "OK"}</span>}
      </div>
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {([["good", "Good rows", s.good], ["watch", "Warnings", s.warning], ["problem", "Errors", s.error]] as const).map(([st, label, n]) => (
          <div key={st} className="min-w-0 rounded-xl border border-hairline p-3">
            <dt><StatusPill status={st} label={label} /></dt>
            <dd className="mt-1 text-2xl font-semibold text-ink"><Figure value={n} unit="count" /></dd>
          </div>
        ))}
      </dl>
      {issues.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {issues.map((i, idx) => {
            const x = explainIssue(i);
            return (
              <li key={`${i.check}-${i.severity}-${idx}`} className="space-y-1 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  {i.severity === "error" ? <StatusPill status="problem" label="Error" /> : i.severity === "warning" ? <StatusPill status="watch" label="Warning" /> : <span className="inline-flex items-center gap-1 text-[13px] text-slate-700"><Icon name="info" className="h-3.5 w-3.5" />Note</span>}
                  <b className="text-slate-900">{x.title}</b>
                </div>
                <p className="text-ink"><span className="font-mono">{x.where}</span>{x.column && <>, column <code className="rounded bg-slate-100 px-1">{x.column}</code></>}. {x.fix}</p>
                <p className="text-[13px] text-slate-600">{i.message} <span className="whitespace-nowrap">(check: {i.check}, {num(i.rows)} rows)</span></p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-good-700">No problems found.</p>
      )}
      {!!r.failed_rows?.length && (
        <div data-testid="failed-rows">
          <h3 className="mb-1 text-sm font-semibold text-slate-900">Rows that will not be saved</h3>
          <div className="max-h-72 overflow-y-auto rounded-xl border border-line">
            <Table caption={<span className="sr-only">Every failed row with its line in the file and the reason</span>} head={["Line", "Row", "Reason"]} rows={r.failed_rows.map((f) => [num(f.line), f.label || "no name", f.reasons.join(" ")])} />
          </div>
          {r.rows_excluded > r.failed_rows.length && <p className="mt-1 text-[13px] text-slate-600">The first {num(r.failed_rows.length)} of {num(r.rows_excluded)} rows are listed.</p>}
        </div>
      )}
    </div>
  );
}
