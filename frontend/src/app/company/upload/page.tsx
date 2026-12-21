"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { api, download, waitForJob, type Job } from "@/lib/api";
import { initialMapping, isSpreadsheetName, missingRequiredFields, targetFieldsFor } from "@/lib/excelImport";
import { clearCache, useApi } from "@/lib/useApi";
import { num, stamp } from "@/lib/format";
import { canSave, explainError, hasProblems, importResult, uploadSteps, type Report } from "@/lib/upload";
import { Button, Card, DASH, ErrorBox, Field, LinkButton, Notice, Page, Table, inputCls } from "@/components/ui";
import { DropZone } from "@/components/kit/drop-zone";
import { JobProgress } from "@/components/kit/job-progress";
import { QualityReport } from "@/components/kit/quality-report";
import { StatusPill } from "@/components/kit/status-pill";
import { Stepper } from "@/components/kit/stepper";

type Templates = { required_files: string[]; templates: Record<string, { required: string[]; optional: string[]; key: string[] }>; rules: Record<string, string> };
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

const JOB_WORDS: Record<string, string> = { queued: "Waiting for the background worker to start…", running: "Working…", succeeded: "Done.", failed: "Failed" };
const ORDER = ["products", "shops", "sales"];

function JobLine({ job }: { job: Job | null }) {
  if (!job) return null;
  const busy = ["queued", "running"].includes(job.status);
  return (
    <JobProgress testId="job-status" tone={busy ? "busy" : job.status === "succeeded" ? "done" : "failed"}>
      {JOB_WORDS[job.status] ?? job.status}{job.error ? ` ${explainError(job.error)}` : ""}
    </JobProgress>
  );
}

export default function UploadPage() {
  const readOnly = false;
  const router = useRouter();
  const tpls = useApi<Templates>("/uploads/templates");
  const tpl = tpls.data;
  const history = useApi<UploadRow[]>("/uploads");
  const [kind, setKind] = useState("products");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewOut | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [res, setRes] = useState<UploadOut | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaveOut, setLeaveOut] = useState(false); // save the good rows and leave the red ones out
  const [done, setDone] = useState<{ kind: string; rows: number } | null>(null);
  const [loadJob, setLoadJob] = useState<Job | null>(null);
  const [runJob, setRunJob] = useState<Job | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [deleted, setDeleted] = useState<string | null>(null);
  const loadedKinds = new Set((history.data ?? []).filter((u) => u.status === "loaded").map((u) => u.kind));
  const running = !!runJob && ["queued", "running"].includes(runJob.status);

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

  // Choosing or dropping a file only selects it: the check starts when the user presses "Check file", and nothing is saved before Save.
  function pick(f: File | null) {
    setFile(f);
    setPreview(null);
    setRes(null);
    setLoadJob(null);
    setDone(null);
    setLeaveOut(false);
    setErr(null);
    if (f && isSpreadsheetName(f.name)) void fetchPreview(f, kind);
  }

  async function check() {
    if (!file) return;
    if (isSpreadsheetName(file.name) && !preview) return void (await fetchPreview(file, kind));
    setErr(null);
    setRes(null);
    setLoadJob(null);
    setDone(null);
    setLeaveOut(false);
    setChecking(true);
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
    } finally {
      setChecking(false);
    }
  }

  async function save() {
    if (!res) return;
    setSaving(true);
    setErr(null);
    try {
      const r = await api<{ job_id: string }>(`/uploads/${res.upload_id}/confirm`, { method: "POST" });
      const j = await waitForJob(r.job_id, setLoadJob);
      setLoadJob(j);
      history.reload();
      if (j.status === "succeeded") {
        const next = ORDER[ORDER.indexOf(kind) + 1]; // undefined for the last kind and for kinds outside the three
        setDone({ kind, rows: res.report.rows_valid });
        toast.success(`${num(res.report.rows_valid)} rows of ${kind} saved`, { description: next ? `Next, upload ${next}.` : "Now run the analysis below." });
        if (next) { setKind(next); setFile(null); }
      }
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function runAnalysis() {
    setErr(null);
    try {
      const r = await api<{ job_id: string }>("/engines/all/run", { method: "POST", json: { params: {} } });
      const j = await waitForJob(r.job_id, setRunJob, 3000);
      setRunJob(j);
      clearCache();
      if (j.status === "succeeded") toast.success("The analysis is finished", { description: "Every page now uses your data.", action: { label: "See the forecast", onClick: () => router.push("/company/forecast") } });
    } catch (x) {
      setRunJob(null);
      setErr((x as Error).message);
    }
  }

  const activeTpl = tpl?.templates[kind];
  if (tpls.error) return <ErrorBox error={explainError(tpls.error)} onRetry={tpls.reload} />;
  const missingReq = preview && activeTpl ? missingRequiredFields(kind, activeTpl, mapping) : [];
  const problems = !!res && hasProblems(res.report) && !leaveOut;
  const next = ORDER[ORDER.indexOf(kind) + 1];

  return (
    <Page
      title="Upload data"
      back={DASH}
      icon="upload"
      intro="Upload your products, shops and sales as CSV or Excel (.xls, .xlsx) files, in that order. Each file is checked first and you see a quality report; nothing is saved until you press Save. Then run the analysis."
      ready={!!tpl}
      summary={history.data && (
        <div className="flex flex-wrap gap-2" data-testid="upload-progress">
          {ORDER.map((k) => <StatusPill key={k} status={loadedKinds.has(k) ? "good" : "watch"} label={`${k}.csv ${loadedKinds.has(k) ? "loaded" : "not loaded yet"}`} />)}
          {ORDER.every((k) => loadedKinds.has(k)) && <span className="font-medium">All three are in. Run the analysis below.</span>}
        </div>
      )}
    >
      <Card title="Templates" aside={tpl ? `Required: ${tpl.required_files.join(", ")}` : ""}>
        {tpl && (
          <Table
            testId="templates"
            head={["File", "Required columns", "Optional columns", ""]}
            rows={Object.entries(tpl.templates).map(([k, v]) => [
              <b key="k">{k}.csv</b>,
              <span key="r" className="font-mono text-xs">{v.required.join(", ")}</span>,
              <span key="o" className="font-mono text-xs text-slate-600">{v.optional.join(", ") || "–"}</span>,
              <button key="d" type="button" className="min-h-11 whitespace-nowrap px-2 text-sm text-brand-700 underline" onClick={() => void download(`/uploads/templates/${k}.csv`, `${k}.csv`).catch((x) => setErr((x as Error).message))}>Download template</button>,
            ])}
          />
        )}
        {tpl && <ul className="mt-2 list-disc pl-5 text-[13px] text-slate-600">{Object.entries(tpl.rules).map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}</ul>}
        <div className="mt-3" data-testid="daily-updates-help">
          <Notice kind="info">
            <p className="font-medium">Daily updates &amp; operational entry</p>
            <p className="mt-1">
              You can upload daily sales, company stock (<code>opening_stock</code>, <code>damaged_stock</code>) and
              deliveries (<code>company_delivery</code>) at any time, unless your admin set a limit. In a daily sales
              file, name the first column <code>date</code>; the days are added up per week. Direct operational entries (daily production, stock adjustments, lifting and SR orders)
              are never limited by the data-update window.
            </p>
          </Notice>
        </div>
      </Card>
      <Card title="Upload and check">
        <div className="max-w-xl space-y-5">
          <Stepper label="Upload steps" steps={uploadSteps({ hasFile: !!file, checked: !!res, problems, saved: !!done })} />
          <div className="space-y-4">
            <Field label="File type" hint="Upload products first, then shops, then sales.">
              <select
                className={inputCls}
                value={kind}
                onChange={(e) => {
                  const nk = e.target.value;
                  setKind(nk);
                  setPreview(null);
                  setRes(null);
                  setLoadJob(null);
                  setDone(null);
                  setLeaveOut(false);
                  setErr(null);
                  if (file && isSpreadsheetName(file.name)) void fetchPreview(file, nk);
                }}
                disabled={readOnly}
              >
                {Object.keys(tpl?.templates ?? { shops: 1 }).map((k) => <option key={k}>{k}</option>)}
              </select>
            </Field>
            <button type="button" className="-mt-2 min-h-11 text-sm text-brand-700 underline" onClick={() => void download(`/uploads/templates/${kind}.csv`, `${kind}.csv`).catch((x) => setErr((x as Error).message))}>Download the {kind} template</button>
            <DropZone
              file={file}
              onFile={pick}
              sheets
              disabled={readOnly}
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hint={`CSV or Excel (.csv, .xlsx, .xls), up to 50 MB. Columns for ${kind}.csv: ${activeTpl?.required.join(", ") ?? "see the template"}.`}
            />
            {(previewBusy || checking) && <JobProgress tone="busy">{previewBusy ? "Reading your spreadsheet…" : "Checking your file. Nothing is saved yet."}</JobProgress>}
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
                    <option value="">Not mapped</option>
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
            {err && <ErrorBox error={explainError(err)} />}
            <div className="flex flex-wrap gap-3">
              <Button size="lg" kind={res ? "secondary" : "primary"} onClick={() => void check()} loading={checking || previewBusy} disabled={readOnly || !file || (!!preview && missingReq.length > 0)}>
                {preview ? "Check mapped file" : "Check file"}
              </Button>
              {file && !preview && !isSpreadsheetName(file.name) && (
                <Button kind="secondary" size="lg" disabled={previewBusy} onClick={() => void fetchPreview(file, kind)}>Map columns</Button>
              )}
            </div>
          </div>
        </div>
        {res && !done && (
          <div className="mt-6 max-w-3xl space-y-4 border-t border-line pt-5" data-testid="quality-report">
            <QualityReport report={res.report} />
            {res.report.can_load && hasProblems(res.report) && (
              <label className="flex min-h-11 items-start gap-3 text-sm text-slate-800">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={leaveOut} onChange={(e) => setLeaveOut(e.target.checked)} />
                <span>Save the {num(res.report.rows_valid)} good rows and leave out the {num(res.report.rows_excluded)} rows with errors. I will fix those rows and upload them again.</span>
              </label>
            )}
            {!res.report.can_load ? <Notice kind="problem">This file cannot be saved. Fix the errors above in your file, then choose it again.</Notice> : problems && <Notice kind="warn">Save is off while rows have errors. Fix them in your file and choose it again, or leave those rows out.</Notice>}
            <Button testId="confirm-upload" size="lg" onClick={save} loading={saving} disabled={!canSave(res.report, leaveOut) || !!loadJob}>
              Save {num(res.report.rows_valid)} rows
            </Button>
          </div>
        )}
        {res && !done && <div className="mt-3"><JobLine job={loadJob} /></div>}
        {done && (
          <div className="mt-6 space-y-3 border-t border-line pt-5">
            <JobLine job={loadJob} />
            <Notice kind="success">
              <span data-testid="import-result">{res ? importResult(res.report, loadJob?.result as Record<string, number> | null) : `${num(done.rows)} rows saved.`}</span> {next ? `Next, upload ${next}.csv.` : "Next, run the analysis below."}
              {done.kind === "products" && <> <Link className="underline" href="/company/setup">See your products</Link></>}
            </Notice>
          </div>
        )}
      </Card>
      <Card title="Run the analysis" aside="Forecast, hotspots, distribution, targets and routes, all from your data">
        <div className="max-w-xl space-y-3">
          <p className="text-sm text-slate-700">Usually 1 to 4 minutes. You can also start it from the dashboard. Without sales data it gives an estimated forecast, hotspots and possible shop locations.</p>
          <Button testId="rerun-all" size="lg" kind="secondary" loading={running} disabled={readOnly} onClick={runAnalysis}>Run analysis</Button>
          <JobLine job={runJob} />
          {runJob?.status === "succeeded" && <LinkButton href="/company/forecast" kind="secondary">See the forecast</LinkButton>}
        </div>
      </Card>
      <Card title="Upload history">
        <Table head={["When", "File", "Type", "Rows", "Status"]} rows={(history.data ?? []).map((u) => [stamp(u.created_at), u.filename, u.kind, num(u.rows), u.status === "loaded" ? <StatusPill key="s" status="good" label="Loaded" /> : u.status])} />
        {history.data && !history.data.length && <p className="text-sm text-slate-600">No uploads yet. Your first file will show here.</p>}
      </Card>
      <Card title="Delete all my data">
        <p className="text-sm text-slate-700">This deletes every shop, product, sales row, upload and engine result of your company. Your user account stays. It cannot be undone.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className={`${inputCls} w-48`} placeholder="Type DELETE" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} disabled={readOnly} aria-label="Type DELETE to confirm" />
          <Button
            kind="danger"
            disabled={readOnly || confirmText !== "DELETE"}
            onClick={async () => {
              setErr(null);
              try {
                const r = await api<{ deleted: Record<string, number> }>("/company/data", { method: "DELETE" });
                clearCache();
                setConfirmText("");
                setDeleted(Object.entries(r.deleted).filter(([, n]) => n).map(([t, n]) => `${t} ${num(n)}`).join(", ") || "nothing to delete");
              } catch (x) {
                setErr((x as Error).message);
              }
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
