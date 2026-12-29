"use client";
import { useLang } from "@/lib/i18n";
import { barHeight } from "@/lib/pastDays";

/** Rows of one measure, the longest bar is the most. The value is text, so nobody has to read the length. */
export function RankBars({ label, rows, testId }: { label: string; rows: { key: string | number; name: string; value: number; text: string }[]; testId?: string }) {
  const top = Math.max(0, ...rows.map((r) => r.value));
  return <ul className="ap-rank" aria-label={label} data-testid={testId ?? "rank-bars"}>{rows.map((r) => <li key={r.key}><span className="ap-text min-w-0 break-words">{r.name}</span><b className="ap-detail tabular-nums">{r.text}</b><i aria-hidden><b style={{ width: `${barHeight(r.value, top)}%` }} /></i></li>)}</ul>;
}

/** Names and values under each other; a row without a value is left out. */
export function Facts({ rows, testId }: { rows: [string, React.ReactNode][]; testId?: string }) {
  return <dl className="ap-facts ap-text" data-testid={testId}>{rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-2">{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/** Views of one page. `count` shows how much waits there. */
export function Tabs<T extends string>({ label, value, onChange, options, testId }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; testId?: string }) {
  const { lang } = useLang();
  return <div role="tablist" aria-label={label} className="ap-tabs" data-testid={testId}>{options.map((o) => <button key={o.value} type="button" role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)} data-testid={`tab-${o.value}`}>{o.label}{!!o.count && <span className="ap-tag" data-tone="wait">{o.count.toLocaleString(lang === "bn" ? "bn-BD" : "en-US")}</span>}</button>)}</div>;
}
