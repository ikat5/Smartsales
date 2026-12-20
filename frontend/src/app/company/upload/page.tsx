"use client";
import { useState } from "react";
import { api, download, waitForJob, type Job } from "@/lib/api";
import { initialMapping, isSpreadsheetName, missingRequiredFields, targetFieldsFor } from "@/lib/excelImport";
import { clearCache, useApi } from "@/lib/useApi";
import { num, stamp } from "@/lib/format";
import { Button, Card, DASH, ErrorBox, Field, Notice, Page, Table, inputCls } from "@/components/ui";

type Templates = { required_files: string[]; templates: Record<string, { required: string[]; optional: string[]; key: string[] }>; rules: Record<string, string> };
type Issue = { check: string; severity: "error" | "warning" | "info"; rows: number; examples?: number[]; message: string };
type FailedRow = { line: number; label: string; reasons: string[] };
type Report = { rows_duplicate?: number; failed_rows?: FailedRow[]; kind: string; rows_in: number; rows_valid: number; rows_excluded: number; can_load: boolean; forecast_blocked: boolean | null; issues: Issue[] };
type UploadOut = { upload_id: string; status: string; report: Report };
type UploadRow = { id: string; kind: string; filename: string; rows: number; status: string; created_at: string };
type SavedMap = { sheet: string; header_row: number; subheader_row: boolean; mapping: Record<string, string> };
type PreviewOut = {
  kind: string;
  filename: string;
  sheets: string[];
  sheet: string;
  total_rows: number;
  header_row: number;
  subheader_row: boolean;
  headers: string[];
  preview_rows: string[][];
  saved_mapping: SavedMap | null;
  suggested_mapping: Record<string, string>;
  template: { required: string[]; optional: string[] };
};

function JobLine({ job }: { job: Job | null }) {
  if (!job) return null;
  const ok = job.status === "succeeded";
  return (
    <p className={`text-sm ${ok ? "text-emerald-700" : ["queued", "running"].includes(job.status) ? "text-slate-600" : "text-rose-700"}`} data-testid="job-status">
      {{ queued: "Waiting for the background worker to start…", running: "Working…", succeeded: "Done.", failed: "Failed" }[job.status] ?? job.status}{job.error ? `: ${job.error}` : ""}
    </p>
  );
}

export default function UploadPage() {
  const readOnly = false;
  const ORDER = ["products", "shops", "sales"];
  const tpl = useApi<Templates>("/uploads/templates").data;
  const history = useApi<UploadRow[]>("/uploads");
  const [kind, setKind] = useState("products");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewOut | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [res, setRes] = useState<UploadOut | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loadJob, setLoadJob] = useState<Job | null>(null);
  const [runJob, setRunJob] = useState<Job | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [deleted, setDeleted] = useState<string | null>(null);
  const loadedKinds = new Set((history.data ?? []).filter((u) => u.status === "loaded").map((u) => u.kind));

  async function fetchPreview(f: File, k: string, opts?: { sheet?: string; headerRow?: number; subheaderRow?: boolean }) {
    setPreviewBusy(true);
    setErr(null);
    setRes(null);
    setLoadJob(null);
    const fd = new FormData();
    fd.append("kind", k);
    fd.append("file", f);
    if (opts?.sheet) fd.append("sheet", opts.sheet);
    if (opts?.headerRow !== undefined) fd.append("header_row", String(opts.headerRow));
    if (opts?.subheaderRow !== undefined) fd.append("subheader_row", String(opts.subheaderRow));
    try {
      const p = await api<PreviewOut>("/factory/import/preview", { method: "POST", body: fd });
      setPreview(p);
      setMapping(initialMapping(p.headers, p.saved_mapping?.mapping ?? null, p.suggested_mapping));
    } catch (x) {
      setErr((x as Error).message);
      setPreview(null);
    } finally {
      setPreviewBusy(false);
    }
  }

  const loaded = loadJob?.result as Record<string, number> | null | undefined;
  const activeTpl = tpl?.templates[kind];
  const missingReq = preview && activeTpl ? missingRequiredFields(kind, activeTpl, mapping) : [];

  return (
    <Page
      title="Upload data"
      back={DASH}
      icon="upload"
      intro="Upload your products, shops and sales as CSV or Excel (.xls, .xlsx) files, in that order. Each file is checked first and you see a quality report; nothing is saved until you press Confirm. Then run the analysis."
      ready={!!tpl}
      summary={history.data && (
        <div className="flex flex-wrap gap-2" data-testid="upload-progress">
          {ORDER.map((k, i) => {
            const done = loadedKinds.has(k);
            return <span key={k} className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset ${done ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20" : "bg-white text-slate-600 ring-slate-300"}`}>{done ? "✓" : i + 1}. {k}.csv {done ? "loaded" : "not loaded yet"}</span>;
          })}
          {ORDER.every((k) => loadedKinds.has(k)) && <span className="rounded-full bg-teal-700 px-3 py-1 text-sm text-white">All three are in: run the analysis (step 3)</span>}
        </div>
      )}
    >
      <Card title="1. Templates" aside={tpl ? `Required: ${tpl.required_files.join(", ")}` : ""}>
        {tpl && (
          <Table
            testId="templates"
            head={["File", "Required columns", "Optional columns", ""]}
            rows={Object.entries(tpl.templates).map(([k, v]) => [
              <b key="k">{k}.csv</b>,
              <span key="r" className="font-mono text-xs">{v.required.join(", ")}</span>,
              <span key="o" className="font-mono text-xs text-slate-500">{v.optional.join(", ") || "–"}</span>,
              <button key="d" className="text-xs text-teal-800 underline" onClick={() => download(`/uploads/templates/${k}.csv`, `${k}.csv`)}>Download</button>,
            ])}
          />
        )}
        {tpl && <ul className="mt-2 list-disc pl-5 text-xs text-slate-600">{Object.entries(tpl.rules).map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}</ul>}
        <div className="mt-3" data-testid="daily-updates-help">
          <Notice kind="info">
            <p className="font-medium">Daily updates &amp; operational entry</p>
            <p className="mt-1">
              When your admin sets the update interval to <b>1 day</b>, you can upload daily sales, company stock (
              <code>opening_stock</code>, <code>damaged_stock</code>) and deliveries (<code>company_delivery</code>) on
              consecutive days. Direct operational entries — daily production, stock adjustments, lifting and SR orders —
              are never limited by the data-update window.
            </p>
          </Notice>
        </div>
      </Card>
      <Card title="2. Upload and check">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!file) return;
            if (isSpreadsheetName(file.name) && !preview) {
              await fetchPreview(file, kind);
              return;
            }
            setErr(null);
            setRes(null);
            setLoadJob(null);
            const fd = new FormData();
            fd.append("kind", kind);
            fd.append("file", file);
            try {
              if (preview) {
                fd.append("sheet", preview.sheet);
                fd.append("header_row", String(preview.header_row));
                fd.append("subheader_row", String(preview.subheader_row));
                fd.append("mapping", JSON.stringify(mapping));
                fd.append("save_mapping", "true");
                setRes(await api<UploadOut>("/factory/import", { method: "POST", body: fd }));
              } else {
                setRes(await api<UploadOut>("/uploads", { method: "POST", body: fd }));
              }
              history.reload();
            } catch (x) {
              setErr((x as Error).message);
            }
          }}
        >
          <div className="w-40">
            <Field label="File type">
              <select
                className={inputCls}
                value={kind}
                onChange={(e) => {
                  const nk = e.target.value;
                  setKind(nk);
                  setPreview(null);
                  if (file && isSpreadsheetName(file.name)) void fetchPreview(file, nk);
                }}
                disabled={readOnly}
              >
                {Object.keys(tpl?.templates ?? { shops: 1 }).map((k) => <option key={k}>{k}</option>)}
              </select>
            </Field>
          </div>
          <Field label="CSV or Excel file (.csv, .xlsx, .xls)">
            <input
              type="file"
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={readOnly}
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                setPreview(null);
                setRes(null);
                if (f && isSpreadsheetName(f.name)) void fetchPreview(f, kind);
              }}
              className="text-sm"
            />
          </Field>
          <Button type="submit" disabled={readOnly || !file || previewBusy || (!!preview && missingReq.length > 0)}>
            {preview ? "Check mapped file" : "Check file"}
          </Button>
          {file && !preview && !isSpreadsheetName(file.name) && (
            <Button kind="secondary" disabled={previewBusy} onClick={() => void fetchPreview(file, kind)}>Map columns</Button>
          )}
        </form>
        {previewBusy && <p className="mt-3 text-sm text-slate-600">Reading spreadsheet…</p>}
        {preview && activeTpl && file && (
          <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4" data-testid="column-mapper">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">Header row &amp; column mapping</div>
              {preview.saved_mapping && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-600/20" data-testid="saved-mapping-badge">Saved mapping loaded</span>}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {preview.sheets.length > 1 && (
                <Field label="Sheet">
                  <select className={inputCls} value={preview.sheet} onChange={(e) => void fetchPreview(file, kind, { sheet: e.target.value })}>
                    {preview.sheets.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Header row (1-based)">
                <input
                  className={`${inputCls} w-28`}
                  type="number"
                  min={1}
                  max={Math.max(1, preview.total_rows)}
                  value={preview.header_row + 1}
                  onChange={(e) => void fetchPreview(file, kind, { sheet: preview.sheet, headerRow: Math.max(0, Number(e.target.value) - 1), subheaderRow: preview.subheader_row })}
                  data-testid="header-row-input"
                />
              </Field>
              <label className="flex items-center gap-2 pb-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={preview.subheader_row}
                  onChange={(e) => void fetchPreview(file, kind, { sheet: preview.sheet, headerRow: preview.header_row, subheaderRow: e.target.checked })}
                  data-testid="subheader-toggle"
                />
                Two-row header (units on next row)
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {targetFieldsFor(kind, activeTpl).map((f) => (
                <Field key={f.key} label={`${f.key}${f.required ? " *" : ""}`} hint={f.hint}>
                  <select
                    className={inputCls}
                    value={mapping[f.key] ?? ""}
                    onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))}
                    data-testid={`map-${f.key}`}
                  >
                    <option value="">— not mapped —</option>
                    {preview.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </Field>
              ))}
            </div>
            {missingReq.length > 0 && <p className="text-xs text-rose-700">Map required columns first: {missingReq.join(", ")}.</p>}
            {preview.preview_rows.length > 0 && (
              <div className="overflow-x-auto">
                <Table head={preview.headers} rows={preview.preview_rows.slice(0, 5)} />
              </div>
            )}
          </div>
        )}
        {err && <div className="mt-3"><ErrorBox error={err} /></div>}
        {res && (
          <div className="mt-4 space-y-3" data-testid="quality-report">
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
              <div><div className="text-xs text-slate-500">Total rows</div>{num(res.report.rows_in)}</div>
              <div><div className="text-xs text-slate-500">Ready to import</div>{num(res.report.rows_valid)}</div>
              <div><div className="text-xs text-slate-500">Failed (not imported)</div>{num(res.report.rows_excluded)}</div>
              <div><div className="text-xs text-slate-500">of these, duplicates</div>{num(res.report.rows_duplicate ?? 0)}</div>
              <div><div className="text-xs text-slate-500">Forecast</div>{res.report.forecast_blocked ? <b className="text-rose-700">blocked (under 6 weeks)</b> : res.report.forecast_blocked === false ? "OK" : "–"}</div>
            </div>
            {res.report.issues.length ? (
              <Table
                head={["Check", "Severity", "Rows", "What it means"]}
                rows={res.report.issues.map((i) => [i.check, <span key="s" className={i.severity === "error" ? "text-rose-700" : i.severity === "warning" ? "text-amber-700" : "text-slate-600"}>{i.severity}</span>, num(i.rows), i.examples?.length ? `${i.message} (line ${i.examples.join(", ")}${i.rows > i.examples.length ? ", …" : ""})` : i.message])}
              />
            ) : (
              <p className="text-sm text-emerald-700">No problems found.</p>
            )}
            {!!res.report.failed_rows?.length && (
              <div data-testid="failed-rows">
                <h3 className="mb-1 text-sm font-semibold text-slate-900">Rows that will not be imported</h3>
                <div className="max-h-72 overflow-y-auto">
                  <Table head={["Line in file", "Row", "Reason"]} rows={res.report.failed_rows.map((f) => [num(f.line), f.label || "–", f.reasons.join(" ")])} />
                </div>
                {res.report.rows_excluded > res.report.failed_rows.length && <p className="mt-1 text-xs text-slate-500">The first {num(res.report.failed_rows.length)} of {num(res.report.rows_excluded)} are shown.</p>}
              </div>
            )}
            <div className="flex items-center gap-3">
              <Button
                testId="confirm-upload"
                disabled={!res.report.can_load || !!loadJob}
                onClick={async () => {
                  const r = await api<{ job_id: string }>(`/uploads/${res.upload_id}/confirm`, { method: "POST" });
                  const j = await waitForJob(r.job_id, setLoadJob);
                  setLoadJob(j);
                  history.reload();
                  const next = ORDER[ORDER.indexOf(kind) + 1];
                  if (j.status === "succeeded" && next) { setKind(next); setFile(null); }
                }}
              >
                Confirm and load {num(res.report.rows_valid)} rows
              </Button>
              {!res.report.can_load && <span className="text-sm text-rose-700">This file cannot be loaded. Fix the errors and upload again.</span>}
            </div>
            <JobLine job={loadJob} />
            {loadJob?.status === "succeeded" && loaded && (
              <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="import-result">
                <b>{num(res.report.rows_in)}</b> rows in the file: <b>{num(loaded.rows_valid)}</b> imported
                {loaded.rows_new != null && <> ({num(loaded.rows_new)} new, {num(loaded.rows_updated)} updated)</>}, <b>{num(loaded.rows_excluded)}</b> failed, {num(res.report.rows_duplicate ?? 0)} of them duplicates.
              </p>
            )}
          </div>
        )}
      </Card>
      <Card title="3. Run the analysis" aside="Forecast, hotspots, distribution, targets and routes, all from your data">
        <div className="flex items-center gap-3">
          <Button
            testId="rerun-all"
            disabled={readOnly || (!!runJob && ["queued", "running"].includes(runJob.status))}
            onClick={async () => {
              const r = await api<{ job_id: string }>("/engines/all/run", { method: "POST", json: { params: {} } });
              const j = await waitForJob(r.job_id, setRunJob, 3000);
              setRunJob(j);
              clearCache();
            }}
          >
            Run analysis
          </Button>
          <span className="text-xs text-slate-500">Usually 1–4 minutes. You can also start it from the dashboard. Without sales data it gives an estimated forecast, hotspots and possible shop locations.</span>
        </div>
        <JobLine job={runJob} />
      </Card>
      <Card title="Upload history">
        <Table head={["When", "File", "Type", "Rows", "Status"]} rows={(history.data ?? []).map((u) => [stamp(u.created_at), u.filename, u.kind, num(u.rows), u.status])} />
        {history.data && !history.data.length && <p className="text-sm text-slate-500">No uploads yet.</p>}
      </Card>
      <Card title="Delete all my data">
        <p className="text-sm text-slate-700">This deletes every shop, product, sales row, upload and engine result of your company. Your user account stays. It cannot be undone.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className={`${inputCls} w-48`} placeholder="Type DELETE" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} disabled={readOnly} aria-label="Type DELETE to confirm" />
          <Button
            kind="danger"
            disabled={readOnly || confirmText !== "DELETE"}
            onClick={async () => {
              const r = await api<{ deleted: Record<string, number> }>("/company/data", { method: "DELETE" });
              clearCache();
              setConfirmText("");
              setDeleted(Object.entries(r.deleted).filter(([, n]) => n).map(([t, n]) => `${t} ${num(n)}`).join(", ") || "nothing to delete");
            }}
          >
            Delete all my data
          </Button>
        </div>
        {deleted && <p className="mt-2 text-sm text-slate-700">Deleted: {deleted}.</p>}
      </Card>
    </Page>
  );
}
