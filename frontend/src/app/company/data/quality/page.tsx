"use client";
import { useState } from "react";
import { orderLink } from "@/components/DataPages";
import { DataFilterBar, DataTable } from "@/components/DataTable";
import { StatusPill } from "@/components/kit/status-pill";
import { useSession } from "@/components/Shell";
import { Button, Card, ErrorBox, Loading, Notice, Page, Select, Stat, Table } from "@/components/ui";
import { api } from "@/lib/api";
import { withFilters, type DataFilters } from "@/lib/dataTables";
import { num, pct, stamp } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Issue = { key: string; label: string; kind: "missing" | "invalid"; hint: string; lines: number };
type Quality = {
  lines: number; issues: Issue[]; missing: number; invalid: number; success_pct: number | null; unconfirmed_days: number; orders: { total: number; copied: number; complete: number };
  events: { done: number; waiting: number; again: number; failed: number; repeats: number; last_done: string | null }; weather: { status: string; at: string; error: string | null } | null;
};

export default function DataQuality() {
  const { readOnly } = useSession();
  const [filters, setFilters] = useState<DataFilters>({});
  const [issue, setIssue] = useState<Issue | null>(null);
  const [status, setStatus] = useState("failed");
  const [round, setRound] = useState(0);
  const [msg, setMsg] = useState<{ kind: "success" | "problem"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: q, error, reload } = useApi<Quality>(withFilters("/data/quality", filters));

  async function retry(ids?: number[]) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ again: number; worked: number }>("/data/quality/retry", { method: "POST", json: { ids: ids ?? null } });
      setMsg({ kind: "success", text: `${num(r.again)} tried again, ${num(r.worked)} worked off now. The rest follows by itself.` });
      reload();
      setRound((n) => n + 1);
    } catch (e) {
      setMsg({ kind: "problem", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Data quality" intro="What was collected, what is missing, and what failed. Nothing is thrown away: a failed step stays here until it works." ready={!!q}>
      {!readOnly && <Button onClick={() => retry()} loading={busy} testId="retry-all">Try failed work again</Button>}
      <DataFilterBar value={filters} onChange={(f) => { setFilters(f); setIssue(null); }} />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {error ? <ErrorBox error={error} onRetry={reload} /> : !q ? <Loading what="Checking the data" /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="quality-cards">
            <Stat label="Complete" value={q.success_pct == null ? "–" : pct(q.success_pct)} sub={`${num(q.orders.complete)} of ${num(q.orders.total)} orders`} status={q.success_pct == null ? null : q.success_pct >= 99 ? "good" : "watch"} />
            <Stat label="Failed work" value={num(q.events.failed)} status={q.events.failed ? "problem" : "good"} />
            <Stat label="Waiting work" value={num(q.events.waiting)} sub={q.events.again ? `${num(q.events.again)} tried before` : undefined} />
            <Stat label="Repeats ignored" value={num(q.events.repeats)} sub="the same message sent twice" />
            <Stat label="Details missing" value={num(q.missing)} sub={`in ${num(q.lines)} order lines`} />
            <Stat label="Wrong values" value={num(q.invalid)} status={q.invalid ? "problem" : "good"} />
            <Stat label="Last work" value={q.events.last_done ? stamp(q.events.last_done) : "–"} />
            <Stat label="Weather service" value={q.weather ? (q.weather.status === "failed" ? "No answer" : q.weather.status === "running" ? "Working" : "Working well") : "Not asked yet"} sub={q.weather ? stamp(q.weather.at) : undefined} status={q.weather?.status === "failed" ? "watch" : null} />
          </div>
          {q.weather?.error && <Notice kind="warn">{q.weather.error}</Notice>}
          {!!q.unconfirmed_days && <Notice>{num(q.unconfirmed_days)} days near today lie close to a moon date that is not confirmed yet.</Notice>}
          <Card title="Missing and wrong details" aside="Counted now, in order lines. Press a number to see them.">
            <Table testId="quality-issues" head={["What", "Order lines", "", "What to do"]} align={["left", "right", "left", "left"]}
              rows={[...q.issues].sort((a, b) => Number(b.kind === "invalid" && !!b.lines) - Number(a.kind === "invalid" && !!a.lines) || b.lines - a.lines).map((i) => [
                i.label,
                i.lines ? <button key="n" type="button" className="min-h-11 px-2 font-medium text-teal-800 underline" onClick={() => setIssue(i)} aria-label={`Show ${i.label}`} data-testid={`issue-${i.key}`}>{num(i.lines)}</button> : "0",
                <StatusPill key="s" status={!i.lines ? "good" : i.kind === "invalid" ? "problem" : "watch"} label={!i.lines ? "Complete" : i.kind === "invalid" ? "Wrong" : "Missing"} />,
                <span key="h" className="block min-w-48 max-w-80">{i.lines ? i.hint : "–"}</span>,
              ])} />
          </Card>
          {issue && <DataTable key={issue.key} name="lines" title={issue.label} filters={{ ...filters, issue: issue.key }} href={orderLink} limit={20} />}
          <div className="max-w-xs"><Select label="Work behind the orders" value={status} onChange={setStatus} testId="event-status" options={[{ value: "failed", label: "Failed" }, { value: "waiting", label: "Waiting" }, { value: "done", label: "Done" }, { value: "", label: "Everything" }]} /></div>
          <DataTable key={round} name="events" title="Work" filters={{ date_from: filters.date_from, date_to: filters.date_to, shop_id: filters.shop_id, status }} empty="No such work. That is good for failed work." limit={20}
            action={(r) => !readOnly && r.status !== "done" && <Button kind="secondary" loading={busy} onClick={() => retry([Number(r.id)])} testId="retry-one">Try again</Button>} />
        </>
      )}
    </Page>
  );
}
