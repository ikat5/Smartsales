"use client";
import { useState } from "react";
import { api, waitForJob, type Job } from "@/lib/api";
import { clearCache, useApi } from "@/lib/useApi";
import { longDate, num } from "@/lib/format";
import { Button, Card, DASH, ErrorBox, Field, Notice, Page, Stat, Table, Empty, LinkButton } from "@/components/ui";

type History = { first_week: string | null; last_week: string | null; weeks: number; rows: number; next_week: string | null; ready_from: string | null };
type Issue = { check: string; severity: string; rows: number; message: string };
type Report = { rows_in: number; rows_valid: number; can_load: boolean; issues: Issue[]; stats: { first_week?: string; last_week?: string; new_weeks?: number; updated_weeks?: number; history_weeks?: number } };
type UploadOut = { upload_id: string; report: Report };

const STEP: Record<string, string> = { check: "Checking the file…", load: "Adding the rows to your sales history…", run: "Updating forecast, hotspots, distribution, targets and routes (1–4 minutes)…", done: "Done. Every result now includes the new week.", failed: "Failed" };

export default function Weekly() {
  const hist = useApi<History>("/company/sales-history");
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<UploadOut | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [, setJob] = useState<Job | null>(null);
  const h = hist.data;
  if (h && !h.weeks) return <Empty title="No sales history yet" action={<LinkButton href="/company/upload">Upload data</LinkButton>}>First load your products, shops and full sales history on the Upload page. After that, add one week of sales here every 7 days.</Empty>;
  const due = h?.ready_from ? new Date(h.ready_from + "T00:00:00").getTime() <= Date.now() : false;
  const st = res?.report.stats;
  const busy = step === "check" || step === "load" || step === "run";

  async function check() {
    if (!file) return;
    setErr(null); setRes(null); setStep("check");
    const fd = new FormData();
    fd.append("kind", "sales");
    fd.append("file", file);
    try { setRes(await api<UploadOut>("/uploads", { method: "POST", body: fd })); setStep(null); }
    catch (x) { setErr((x as Error).message); setStep(null); }
  }

  async function addAndUpdate() {
    if (!res) return;
    setErr(null); setStep("load");
    const l = await waitForJob((await api<{ job_id: string }>(`/uploads/${res.upload_id}/confirm`, { method: "POST" })).job_id, setJob);
    if (l.status !== "succeeded") { setStep("failed"); setErr(l.error ?? "Loading failed"); return; }
    setStep("run");
    const r = await waitForJob((await api<{ job_id: string }>("/engines/all/run", { method: "POST", json: { params: {} } })).job_id, setJob, 3000);
    clearCache();
    hist.reload();
    if (r.status !== "succeeded") { setStep("failed"); setErr(r.error ?? "The analysis failed"); return; }
    setStep("done"); setRes(null); setFile(null);
  }

  return (
    <Page
      title="Weekly sales update"
      back={DASH}
      icon="upload"
      ready={!!h}
      intro="Every 7 days, add the sales of the week that just ended. They are added to your sales history (nothing is replaced), and the forecast, hotspots, distribution, targets and routes are updated automatically. Each week of real sales makes the forecast more accurate."
      summary={h && (
        <>
          <p>Your sales history runs from <b>{longDate(h.first_week)}</b> to the week of <b>{longDate(h.last_week)}</b>: {num(h.weeks)} weeks.</p>
          <p>{due ? <>The week of <b>{longDate(h.next_week)}</b> has ended: <b>add its sales now.</b></> : <>Next: the week of <b>{longDate(h.next_week)}</b>. Add it from <b>{longDate(h.ready_from)}</b>, once the week has ended.</>}</p>
        </>
      )}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Weeks of sales stored" value={num(h?.weeks)} sub={`${num(h?.rows)} rows`} />
        <Stat label="Last week in your data" value={longDate(h?.last_week)} />
        <Stat label="Next week to add" value={longDate(h?.next_week)} sub={due ? "Ready to add" : `From ${longDate(h?.ready_from)}`} />
      </div>
      <Card title="Add one week of sales" aside="Same columns as sales.csv: week_start (or date), shop_id, sku, qty, value">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="This week's sales (CSV)">
            <input data-testid="weekly-file" type="file" accept=".csv,text/csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRes(null); setStep(null); }} className="text-sm" />
          </Field>
          <Button testId="weekly-check" onClick={check} disabled={!file || busy}>Check file</Button>
        </div>
        {err && <div className="mt-3"><ErrorBox error={err} /></div>}
        {res && (
          <div className="mt-4 space-y-3" data-testid="weekly-report">
            <p className="text-sm">
              {num(res.report.rows_valid)} of {num(res.report.rows_in)} rows are valid. This file covers {st?.first_week === st?.last_week ? <>the week of <b>{longDate(st?.first_week)}</b></> : <>the weeks of <b>{longDate(st?.first_week)}</b> to <b>{longDate(st?.last_week)}</b></>}:
              {" "}<b>{num(st?.new_weeks ?? 0)} new</b> week(s){st?.updated_weeks ? <>, and <b>{num(st.updated_weeks)}</b> week(s) you already had, whose rows will be replaced by this file</> : null}. After this you will have {num(st?.history_weeks)} weeks.
            </p>
            {!!res.report.issues.length && <Table head={["Check", "Severity", "Rows", "What it means"]} rows={res.report.issues.map((i) => [i.check, i.severity, num(i.rows), i.message])} />}
            <Button testId="weekly-add" disabled={!res.report.can_load || busy} onClick={addAndUpdate}>Add to my sales and update everything</Button>
            {!res.report.can_load && <Notice kind="warn">This file cannot be added. Fix the errors above and check it again.</Notice>}
          </div>
        )}
        {step && <p className={`mt-3 text-sm ${step === "done" ? "text-emerald-700" : step === "failed" ? "text-rose-700" : "text-slate-600"}`} data-testid="weekly-status">{STEP[step]}</p>}
      </Card>
    </Page>
  );
}
