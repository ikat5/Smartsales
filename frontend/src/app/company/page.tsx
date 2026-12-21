"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { api, waitForJob, type Job } from "@/lib/api";
import { clearCache, useApi } from "@/lib/useApi";
import { dhakaToday } from "@/lib/dashboard";
import { rangeDates, seriesOf } from "@/lib/velocity";
import type { ReportData } from "@/lib/report";
import { longDate, stamp, timeLeft } from "@/lib/format";
import { Icon, type IconName } from "@/components/Icon";
import { AttentionToday } from "@/components/AttentionToday";
import { ActivityFeed } from "@/components/ActivityFeed";
import { Spotlight } from "@/components/fx/spotlight";
import { SupplyFlow } from "@/components/SupplyFlow";
import { SalesVelocity } from "@/components/SalesVelocity";
import { Skeleton } from "@/components/kit/skeleton";
import { useSession } from "@/components/Shell";
import { Button, Card, Page } from "@/components/ui";

type Engines = Record<string, { finished_at: string; tag: string; blocked?: unknown } | null>;
type Upload = { id: string; kind: string; status: string; created_at: string };
type State = "ready" | "outdated" | "notrun" | "locked" | "info";
const NO_SALES = ["forecast", "hotspots"]; // these two also run without sales data
const t = (iso?: string) => (iso ? new Date(iso).getTime() : 0);

const BOXES: { href: string; icon: IconName; title: string; question: string; engine?: string }[] = [
  { href: "forecast", icon: "chart", title: "Demand forecast", question: "How much will we sell in the next 8 weeks, and why?", engine: "forecast" },
  { href: "hotspots", icon: "fire", title: "Hotspots", question: "Where does each product sell best, and where are we missing sales?", engine: "hotspots" },
  { href: "distribution", icon: "truck", title: "Distribution", question: "From the factory to every place: where to keep warehouses, and the cheapest way to serve each upazila?", engine: "distribution" },
  { href: "targets", icon: "users", title: "Targets & salesmen", question: "What target for each shop, and how many salesmen?", engine: "targets" },
  { href: "inventory", icon: "box", title: "Shop stock & range", question: "Which shops will run out, which hold too much, and which products should each shop add or drop?", engine: "inventory" },
  { href: "routes", icon: "route", title: "Route planner", question: "Each salesman's plan for the week: which areas on which day, in what order?", engine: "routes" },
  { href: "upload", icon: "upload", title: "Upload data", question: "Add or replace your shops, products and sales (CSV)." },
  { href: "setup", icon: "building", title: "Company & products", question: "Your company profile and product list." },
  { href: "about", icon: "info", title: "About the data", question: "Where every number comes from, and its licence." },
];

const PILL: Record<State, [string, string]> = {
  ready: ["Results ready", "bg-emerald-50 text-emerald-800 ring-emerald-600/20"],
  outdated: ["Out of date: run analysis", "bg-amber-50 text-amber-800 ring-amber-600/30"],
  notrun: ["Not analysed yet", "bg-slate-100 text-slate-700 ring-slate-400/30"],
  locked: ["Needs your data", "bg-slate-100 text-slate-600 ring-slate-400/30"],
  info: ["", ""],
};

const jobText = (job: Job) =>
  job.status === "queued" ? "Waiting for the background worker to start…" : job.status === "running" ? "This takes 1–4 minutes. You can keep this page open." : job.status === "succeeded" ? "Done." : `Failed: ${job.error}`;

export default function Dashboard() {
  const { company } = useSession();
  const eng = useApi<Engines>("/engines");
  const ups = useApi<Upload[]>("/uploads");
  const hist = useApi<{ next_week: string | null; window: { open: boolean; next_update_at: string | null; seconds_left: number; interval_days: number } }>("/company/sales-history").data;
  const locked = !!hist?.window && !hist.window.open;
  const due = !!hist?.window?.open;
  const today = useMemo(() => dhakaToday(new Date()), []);
  const { from, to, prevFrom } = rangeDates(today, 30);
  const month = useApi<ReportData>(`/trade/reports/daily-trade?date_from=${prevFrom}&date_to=${to}`).data; // same request as the 30D velocity card
  const week = useMemo(() => month && { sales: seriesOf(month, from, to, "sales").slice(-7).map((p) => p.sales), cash: seriesOf(month, from, to, "cash_in").slice(-7).map((p) => p.sales) }, [month, from, to]);
  const [job, setJob] = useState<Job | null>(null);
  const loaded = new Set((ups.data ?? []).filter((u) => u.status === "loaded").map((u) => u.kind));
  const hasData = ["products", "shops", "sales"].every((k) => loaded.has(k));
  // New products, shops or sales make every result outdated; a new stock count only the stock plan.
  const loadedAt = (kinds: string[]) => Math.max(0, ...(ups.data ?? []).filter((u) => u.status === "loaded" && kinds.includes(u.kind)).map((u) => t(u.created_at)));
  const lastLoad = loadedAt(["products", "shops", "sales"]);
  const lastFor = (engine: string) => (engine === "inventory" ? Math.max(lastLoad, loadedAt(["stock"])) : lastLoad);
  const runs = Object.values(eng.data ?? {}).filter(Boolean).map((r) => r!.finished_at).sort((a, b) => t(a) - t(b));
  const missing = BOXES.filter((b) => b.engine && !eng.data?.[b.engine]).length;
  const outdated = BOXES.some((b) => b.engine && eng.data?.[b.engine] && t(eng.data[b.engine]!.finished_at) < lastFor(b.engine));
  const estimated = NO_SALES.every((e) => eng.data?.[e]);
  const running = !!job && ["queued", "running"].includes(job.status);
  const ready = !!eng.data && !!ups.data;

  const state = (b: (typeof BOXES)[number]): State => {
    if (!b.engine) return "info";
    const r = eng.data?.[b.engine];
    if (r) return t(r.finished_at) < lastFor(b.engine) ? "outdated" : "ready";
    return hasData || NO_SALES.includes(b.engine) ? "notrun" : "locked";
  };

  async function runAll() {
    const r = await api<{ job_id: string }>("/engines/all/run", { method: "POST", json: { params: {} } });
    const j = await waitForJob(r.job_id, setJob, 3000);
    setJob(j);
    clearCache();
    eng.reload();
  }

  return (
    <Page title={company ? `Welcome, ${company.name}` : "Dashboard"} intro="Today at a glance: what needs attention first, then your figures and analyses." ready={ready}>
      <Spotlight>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-12">
          <div className="min-w-0 sm:col-span-2 lg:col-span-8"><SalesVelocity /></div>
          <AttentionToday week={week} />
          <SupplyFlow className="sm:col-span-2 lg:col-span-8" />
          <ActivityFeed className="sm:col-span-2 lg:col-span-4" />
        </div>
      </Spotlight>
      {!ready && <Skeleton className="min-h-28 rounded-2xl" />}
      {ready && (
        <Card title="Analyses"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" data-testid="next-step">
          {!hasData ? (
            <>
              <div>
                <div className="text-sm font-medium text-ink-3">Step 1 of 2</div>
                <div className="mt-1 text-lg font-medium">{estimated ? "Your estimate is ready. Upload your sales for results of your own." : "Upload your products, shops and sales to get started."}</div>
                <div className="text-sm text-ink-2" data-testid="job-status">
                  {job ? jobText(job) : estimated ? "It uses weather, festivals, census and existing shops. Distribution, targets, stock and routes appear once your sales are uploaded." : "No sales data yet? Run the analysis anyway: you get a demand forecast, hotspots and possible shop locations from weather, festivals, census and existing shops."}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button testId="run-all" kind="secondary" onClick={runAll} disabled={running}><Icon name="play" className="h-4 w-4" /> {running ? "Running…" : "Run analysis"}</Button>
                <Link href="/company/upload" className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-ink ring-1 ring-inset ring-hairline-strong hover:bg-subtle"><Icon name="upload" className="h-4 w-4" /> Upload data</Link>
              </div>
            </>
          ) : missing || outdated || running ? (
            <>
              <div>
                <div className="text-sm font-medium text-ink-3">Step 2 of 2</div>
                <div className="mt-1 text-lg font-medium">{running ? "Analysing your data…" : outdated ? "You uploaded new data. Run the analysis again." : "Your data is in. Run the analysis."}</div>
                <div className="text-sm text-ink-2" data-testid="job-status">
                  {job ? jobText(job) : "It runs all six analyses at once, usually in 1–4 minutes."}
                </div>
              </div>
              <Button testId="run-all" kind="secondary" onClick={runAll} disabled={running}><Icon name="play" className="h-4 w-4" /> {running ? "Running…" : "Run analysis"}</Button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-500 text-slate-900"><Icon name="check" /></span><div><div className="text-lg font-medium">All results are up to date.</div><div className="text-sm text-ink-2">Last analysed {stamp(runs[runs.length - 1])}. {locked ? <>Next data upload in <b className="text-ink">{timeLeft(hist!.window.seconds_left)}</b> (opens {stamp(hist!.window.next_update_at)}).</> : due && hist?.next_week ? <>You can upload new data now, starting with the sales of the week of {longDate(hist.next_week)}.</> : null}</div></div></div>
              <Link href="/company/weekly" data-testid="weekly-button" className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-[transform,background-color] duration-[120ms] ease-(--ease-out) active:scale-[0.97] ${"text-ink ring-1 ring-hairline-strong hover:bg-subtle"}`}><Icon name="plus" className="h-4 w-4" /> {locked ? "See when" : "Upload new data"}</Link>
            </>
          )}
        </div></Card>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="boxes">
        {!(ready && company) && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="min-h-44 rounded-2xl" />)}
        {ready && company && BOXES.filter((b) => company?.has_sales !== false || !b.engine || NO_SALES.includes(b.engine)).map((b) => {
          const st = state(b);
          const r = b.engine ? eng.data?.[b.engine] : null;
          return (
            <Link key={b.href} href={`/company/${b.href}`} data-testid={`box-${b.href}`} className="group flex min-h-44 flex-col rounded-2xl border border-line bg-white p-5 shadow-card transition-[transform,box-shadow,border-color] duration-150 ease-(--ease-out) hover:border-brand-300 hover:shadow-raised active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
              <div className="flex items-start justify-between">
                <span className={`grid h-11 w-11 place-items-center rounded-xl ${st === "locked" ? "bg-slate-100 text-slate-500" : "bg-brand-50 text-brand-700"}`}><Icon name={b.icon} className="h-6 w-6" /></span>
                <Icon name="arrow" className="h-5 w-5 text-slate-300 transition-colors duration-150 group-hover:text-brand-600" />
              </div>
              <h2 className="mt-3 font-semibold text-slate-900">{b.title}</h2>
              <p className="mt-1 flex-1 text-sm text-slate-600">{b.question}</p>
              {st !== "info" && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-full px-2 py-0.5 font-medium ring-1 ring-inset ${PILL[st][1]}`}>{PILL[st][0]}</span>
                  {r && <span className="text-slate-500">{stamp(r.finished_at)}</span>}
                </div>
              )}
              {b.href === "upload" && ups.data && (
                <div className="mt-3 flex gap-1.5 text-xs">
                  {["products", "shops", "sales"].map((k) => (
                    <span key={k} className={`rounded-full px-2 py-0.5 ring-1 ring-inset ${loaded.has(k) ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20" : "bg-slate-50 text-slate-600 ring-slate-300"}`}>{loaded.has(k) && <Icon name="check" className="mr-0.5 inline h-3 w-3" />}{k}</span>
                  ))}
                </div>
              )}
            </Link>
          );
        })}
      </div>
    </Page>
  );
}
