"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { api, download, waitForJob, type Job } from "@/lib/api";
import { clearCache, useApi } from "@/lib/useApi";
import { howOften, longDate, num, stamp, timeLeft } from "@/lib/format";
import { explainError, hasProblems, updateProgress, uploadSteps, type Report as FileReport } from "@/lib/upload";
import { Button, Card, DASH, ErrorBox, Field, Notice, Page, Stat, Empty, LinkButton, inputCls } from "@/components/ui";
import { DropZone } from "@/components/kit/drop-zone";
import { JobProgress } from "@/components/kit/job-progress";
import { QualityReport } from "@/components/kit/quality-report";
import { Stepper } from "@/components/kit/stepper";

type Window = { interval_days: number; last_update_at: string | null; next_update_at: string | null; open: boolean; seconds_left: number };
type History = { first_week: string | null; last_week: string | null; weeks: number; rows: number; next_week: string | null; ready_from: string | null; open_week_last_day?: string | null; window: Window };
type Stats = { first_week?: string; last_week?: string; new_weeks?: number; updated_weeks?: number; history_weeks?: number };
type UploadOut = { upload_id: string; report: FileReport & { stats: Stats }; filename: string };

// Every kind of data a company can send in an update. The server loads them master data first.
const KINDS: { kind: string; label: string; what: string }[] = [
  { kind: "sales", label: "Sales", what: "date (daily sales) or week_start (weekly totals), shop_id, sku, qty, value" },
  { kind: "stock", label: "Shop stock", what: "week_start, shop_id, sku, qty_on_hand, qty_on_order" },
  { kind: "shops", label: "New or changed shops", what: "shop_id, name, lat, lon, shop_type, tier, upazila" },
  { kind: "products", label: "New or changed products", what: "sku, name and the product columns" },
  { kind: "salesmen", label: "Salesmen", what: "salesman_id, name, base_union_or_ward_id" },
  { kind: "visits", label: "Salesman visits", what: "salesman_id, shop_id, visit_ts, productive, lines" },
];
const LABEL = Object.fromEntries(KINDS.map((k) => [k.kind, k.label]));
const STEP: Record<string, string> = { check: "Checking the file…", load: "Adding the rows to your data…", run: "Updating forecast, hotspots, distribution, targets, routes and stock (1 to 4 minutes)…", done: "Done. Every result now includes your new data.", failed: "Failed" };

export default function Weekly() {
  const router = useRouter();
  const hist = useApi<History>("/company/sales-history");
  const [kind, setKind] = useState("sales");
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0); // a new key empties the file input
  const [ready, setReady] = useState<Record<string, UploadOut>>({}); // checked files, one per kind
  const [shown, setShown] = useState<string | null>(null); // kind whose check report is open
  const [wait, setWait] = useState(false); // "Check file" was pressed while updates are locked
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [leaveOut, setLeaveOut] = useState(false); // add the good rows and leave the rows with errors out
  const [, setJob] = useState<Job | null>(null);
  const h = hist.data;
  if (hist.error) return <ErrorBox error={explainError(hist.error)} onRetry={hist.reload} />;
  if (h && !h.weeks) return <Empty title="No sales history yet" action={<LinkButton href="/company/upload">Upload data</LinkButton>}>First load your products, shops and full sales history on the Upload page. After that, send an update here {howOften(h.window.interval_days)}.</Empty>;
  const w = h?.window;
  const locked = !!w && !w.open; // unknown while loading: neither open nor locked
  const busy = step === "check" || step === "load" || step === "run";
  const list = KINDS.filter((k) => ready[k.kind]).map((k) => ready[k.kind]);
  const problems = list.some((r) => hasProblems(r.report));
  const canAdd = !!w?.open && list.length > 0 && list.every((r) => r.report.can_load) && (!problems || leaveOut);
  const rep = shown ? ready[shown] : null;
  const st = rep?.report.stats;
  const lockMsg = w && <>Your last upload was on <b>{stamp(w.last_update_at)}</b>. You can upload new data {howOften(w.interval_days)}, so <b>{timeLeft(w.seconds_left)} left</b>: the next upload opens on <b>{stamp(w.next_update_at)}</b>.</>;

  async function check() {
    if (!file) return;
    setErr(null);
    if (locked) { setWait(true); return; } // nothing can be added yet: say when, instead of checking
    setStep("check");
    try {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);
      const r = await api<UploadOut>("/uploads", { method: "POST", body: fd });
      setReady({ ...ready, [kind]: { ...r, filename: file.name } });
      setLeaveOut(false);
      setShown(kind); setFile(null); setInputKey((k) => k + 1); setStep(null);
    } catch (x) { setErr((x as Error).message); setStep(null); }
  }

  async function addAndUpdate() {
    setErr(null); setStep("load");
    try {
      const { job_ids } = await api<{ job_ids: string[] }>("/company/weekly-update", { method: "POST", json: { upload_ids: list.map((r) => r.upload_id) } });
      for (const id of job_ids) { // one after another, in the order the server queued them
        const l = await waitForJob(id, setJob);
        if (l.status !== "succeeded") { setStep("failed"); setErr(l.error ?? "Loading failed"); hist.reload(); return; }
      }
      setStep("run");
      const r = await waitForJob((await api<{ job_id: string }>("/engines/all/run", { method: "POST", json: { params: {} } })).job_id, setJob, 3000);
      clearCache();
      hist.reload();
      if (r.status !== "succeeded") { setStep("failed"); setErr(r.error ?? "The analysis failed"); return; }
      setStep("done"); setReady({}); setShown(null); setLeaveOut(false);
      toast.success("Your data is updated", { description: "Every result now includes the new data.", action: { label: "See the forecast", onClick: () => router.push("/company/forecast") } });
    } catch (x) { setStep("failed"); setErr((x as Error).message); hist.reload(); }
  }

  return (
    <Page
      title="Data update"
      back={DASH}
      icon="upload"
      ready={!!h}
      intro={`You can update ${howOften(w?.interval_days ?? 0)}. Upload what changed: the sales of the day or of the week, and if you have them, shop stock, new shops or products, salesmen and visits. All results are then updated automatically.`}
      summary={h && w && (
        <>
          {locked
            ? <p data-testid="window-closed">{lockMsg}</p>
            : <p data-testid="window-open"><b>You can upload new data now.</b>{w.interval_days > 0 && <> After you upload, the next upload opens {w.interval_days === 1 ? "tomorrow" : `${w.interval_days} days later`}.</>}</p>}
          <p>Your sales history runs from <b>{longDate(h.first_week)}</b> to the week of <b>{longDate(h.last_week)}</b> ({num(h.weeks)} weeks). {h.open_week_last_day
            ? <>The newest week has daily sales up to <b>{longDate(h.open_week_last_day)}</b>. The forecast counts that week when its Sunday is in.</>
            : <>The next sales week to add starts on <b>{longDate(h.next_week)}</b>.</>}</p>
        </>
      )}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Weeks of sales stored" value={num(h?.weeks)} sub={`${num(h?.rows)} rows`} />
        <Stat label="Last upload" value={!w ? "–" : w.last_update_at ? stamp(w.last_update_at) : "Not yet"} sub={`You can upload ${howOften(w?.interval_days ?? 0)}`} />
        <Stat label="Next upload" value={!w ? "–" : locked ? `${timeLeft(w.seconds_left)} left` : "Open now"} sub={!w ? "" : locked ? `Opens ${stamp(w.next_update_at)}` : "You can upload now"} />
      </div>
      <Card title="Upload a file" aside="Choose what the file holds, then check it">
        <div className="max-w-xl space-y-5">
          <Stepper label="Update steps" steps={uploadSteps(step === "done" ? { hasFile: true, checked: true, problems: false, saved: true } : { hasFile: !!file || list.length > 0, checked: list.length > 0, problems: problems && !leaveOut, saved: false })} />
          <Field label="What are you uploading?">
            <select data-testid="weekly-kind" className={inputCls} value={kind} onChange={(e) => { setKind(e.target.value); setWait(false); }}>
              {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}{ready[k.kind] ? " (checked)" : ""}</option>)}
            </select>
          </Field>
          <button
            type="button"
            className="-mt-2 min-h-11 text-sm text-brand-700 underline"
            onClick={() => void download(`/uploads/templates/${kind}.csv`, `${kind}.csv`).catch((x) => setErr((x as Error).message))}
          >
            Download the {LABEL[kind].toLowerCase()} template
          </button>
          <p className="text-sm text-slate-600">Raw materials, dealers, markets, company stock or another type? Upload it on the <Link href="/company/upload" className="text-brand-700 underline">Data page</Link>.</p>
          <DropZone key={inputKey} testId="weekly-file" file={file} accept=".csv,text/csv" hint={`CSV file, up to 50 MB. Columns: ${KINDS.find((k) => k.kind === kind)?.what}.`} onFile={(f) => { setFile(f); setWait(false); setStep(null); }} />
          <Button testId="weekly-check" size="lg" kind={list.length ? "secondary" : "primary"} onClick={check} loading={step === "check"} disabled={!file || busy}>Check file</Button>
        </div>
        {wait && locked && <div className="mt-3" data-testid="weekly-wait"><Notice kind="warn">{lockMsg} Please upload this file then.</Notice></div>}
        {err && <div className="mt-3"><ErrorBox error={explainError(err)} /></div>}
        {list.length > 0 && (
          <div className="mt-5 border-t border-slate-100 pt-4" data-testid="weekly-report">
            <div className="mb-2 text-sm font-semibold text-slate-800">Ready to add</div>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {list.map((r) => {
                const k = Object.keys(ready).find((x) => ready[x] === r)!;
                return (
                  <li key={k} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <b className="w-48">{LABEL[k]}</b>
                    <span className="text-slate-600">{r.filename}</span>
                    <span className={r.report.can_load ? "text-good-700" : "text-problem-700"}>{r.report.can_load ? `${num(r.report.rows_valid)} of ${num(r.report.rows_in)} rows valid` : "Cannot be added"}</span>
                    <span className="ml-auto flex gap-3 text-sm">
                      {r.report.issues.length > 0 && <button type="button" className="min-h-11 px-1 text-brand-700 underline" onClick={() => setShown(shown === k ? null : k)}>{shown === k ? "Hide" : "Show"} problems</button>}
                      <button type="button" className="min-h-11 px-1 text-slate-600 underline" onClick={() => { const n = { ...ready }; delete n[k]; setReady(n); setLeaveOut(false); if (shown === k) setShown(null); }}>Remove</button>
                    </span>
                  </li>
                );
              })}
            </ul>
            {rep && shown === "sales" && (
              <p className="mt-3 text-sm">
                This sales file covers {st?.first_week === st?.last_week ? <>the week of <b>{longDate(st?.first_week)}</b></> : <>the weeks of <b>{longDate(st?.first_week)}</b> to <b>{longDate(st?.last_week)}</b></>}:
                {" "}<b>{num(st?.new_weeks ?? 0)} new</b> week(s){st?.updated_weeks ? <>, and <b>{num(st.updated_weeks)}</b> week(s) you already had, whose rows will be replaced</> : null}. After this you will have {num(st?.history_weeks)} weeks.
              </p>
            )}
            {rep && rep.report.issues.length > 0 && <div className="mt-3"><QualityReport report={rep.report} /></div>}
            {list.some((r) => !r.report.can_load) && <div className="mt-3"><Notice kind="warn">A file cannot be added. Remove it, fix it and check it again.</Notice></div>}
            {list.every((r) => r.report.can_load) && problems && (
              <label className="mt-3 flex min-h-11 items-start gap-3 text-sm text-slate-800">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={leaveOut} onChange={(e) => setLeaveOut(e.target.checked)} />
                <span>Some rows have errors. Add the good rows and leave those rows out. I will fix them and upload them again.</span>
              </label>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button testId="weekly-add" size="lg" loading={busy} disabled={!canAdd} onClick={addAndUpdate}>Add {list.length > 1 ? `these ${list.length} files` : "this file"} and update everything</Button>
              <span className="text-sm text-slate-600">To add another kind of data too, choose it above and check its file first.</span>
            </div>
          </div>
        )}
        {step && <div className="mt-3"><JobProgress testId="weekly-status" value={updateProgress(step)} label="Data update progress" tone={step === "done" ? "done" : step === "failed" ? "failed" : "busy"}>{STEP[step]}</JobProgress></div>}
        {step === "done" && <div className="mt-3"><LinkButton href="/company/forecast" kind="secondary">See the forecast</LinkButton></div>}
      </Card>
    </Page>
  );
}
