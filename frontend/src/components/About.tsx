"use client";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApi } from "@/lib/useApi";
import { TAGS, type Tag } from "@/lib/tags";
import { stamp, wapePct } from "@/lib/format";
import { Num, TagBadge } from "@/components/Tag";
import { Card, ErrorBox, Loading, Page, Table } from "@/components/ui";
import { useChartTheme } from "@/lib/chartTheme";
import { axis, tooltip } from "@/components/kit/chart-frame";

type Source = { title: string; publisher: string; url: string; licence: string; as_of?: string; use: string };
type About = { sources: Record<string, Source> };
type Bench = { label: string; items: { id: number; name: string; dataset: string; metric: string; value: number; baseline_value: number; source_tag: string; created_at: string; details: { baseline: string; note: string } }[] };
type Engines = Record<string, { finished_at: string; code_version: string; seconds: number } | null>;

export function AboutData({ company = true, back }: { company?: boolean; back?: { href: string; label: string } }) {
  const ct = useChartTheme();
  const aboutApi = useApi<About>("/about-data");
  const about = aboutApi.data;
  const bench = useApi<Bench>("/benchmarks").data;
  const engines = useApi<Engines>(company ? "/engines" : null).data;
  if (aboutApi.error) return <ErrorBox error={aboutApi.error} onRetry={aboutApi.reload} />;
  return (
    <Page title={company ? "About the data" : "Data & licences"} intro="Where every number comes from, under which licence, and what each source badge means." ready={!!about} back={back} icon="info">
      <Card title="Source badges">
        <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(TAGS) as Tag[]).filter((t) => t !== "simulated").map((t) => (
            <li key={t} className="rounded-lg bg-slate-50 p-2"><TagBadge tag={t} /><p className="mt-1 text-xs text-slate-600">{TAGS[t].meaning}</p></li>
          ))}
        </ul>
      </Card>
      <Card title="Engine benchmark" aside={bench?.label}>
        <p className="mb-3 rounded bg-sky-50 p-2 text-sm text-sky-900"><b>{bench?.label ?? "public retail benchmark, not Sylhet data"}.</b> It checks that the forecasting pipeline works on outside data; it says nothing about Sylhet sales.</p>
        {bench?.items.map((b) => (
          <div key={b.id} className="grid gap-4 lg:grid-cols-2" data-testid="benchmark">
            <div className="text-sm">
              <div className="font-medium">{b.name}</div>
              <div className="text-xs text-slate-500">{b.dataset} · {stamp(b.created_at)} · {b.details.note}</div>
              <div className="mt-2">Our model: <Num tag={b.source_tag} source={b.dataset} date={b.created_at}>{wapePct(b.value)}</Num> {b.metric}</div>
              <div>{b.details.baseline}: <Num tag={b.source_tag} source={b.dataset} date={b.created_at}>{wapePct(b.baseline_value)}</Num> (lower is better)</div>
            </div>
            <div className="h-32">
              <ResponsiveContainer>
                <BarChart layout="vertical" data={[{ n: "Our model", v: b.value * 100 }, { n: "Same week last year", v: b.baseline_value * 100 }]}>
                  <XAxis type="number" unit="%" {...axis(ct)} />
                  <YAxis type="category" dataKey="n" width={120} {...axis(ct)} />
                  <Tooltip {...tooltip(ct)} formatter={(v: unknown) => `${(v as number).toFixed(1)}%`} />
                  <Bar dataKey="v" fill={ct.main} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ))}
        {bench && !bench.items.length && <p className="text-sm text-slate-500">No benchmark run yet.</p>}
      </Card>
      <Card title="Datasets and licences">
        {!about ? <Loading /> : (
          <Table
            testId="sources"
            head={["Dataset", "Publisher", "Licence", "As of", "Used for"]}
            rows={Object.values(about.sources).map((s) => [
              <a key="t" className="text-teal-800 underline" href={s.url} target="_blank" rel="noreferrer">{s.title}</a>,
              s.publisher, s.licence, s.as_of ?? "–", <span key="u" className="text-xs">{s.use}</span>,
            ])}
          />
        )}
      </Card>
      {engines && (
        <Card title="Engine runs" aside="Every run stores inputs, parameters, code version and outputs">
          <Table head={["Engine", "Finished", "Seconds", "Code version"]} rows={Object.entries(engines).map(([k, v]) => [k, v ? stamp(v.finished_at) : "not run", v?.seconds ?? "–", <span key="c" className="font-mono text-xs">{v?.code_version ?? "–"}</span>])} />
        </Card>
      )}
    </Page>
  );
}
