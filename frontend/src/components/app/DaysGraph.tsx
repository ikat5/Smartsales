"use client";
import { useState } from "react";
import { longDay } from "@/lib/appLook";
import { useLang } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { barDay, weekOf } from "@/lib/pastDays";
import { DayChart } from "./DayChart";
import { Glyph } from "./Glyph";
import { Table } from "@/components/ui";

export type Metric<K extends string> = { key: K; label: string; kind?: "money" | "pct" };
/** Days of any length as bars, seven at a time; one measure at a time, with the same numbers as a table below. */
export function DaysGraph<K extends string>({ days, metrics, title }: { days: ({ day: string } & Record<K, number | null>)[]; metrics: Metric<K>[]; title: string }) {
  const { t, lang } = useLang();
  const [key, setKey] = useState(metrics[0].key), [back, setBack] = useState(0), [picked, setPicked] = useState<string | null>(null), [table, setTable] = useState(false);
  const m = metrics.find((x) => x.key === key) ?? metrics[0], text = (v: number | null) => (v === null ? "–" : m.kind === "money" ? money(v, lang) : digits(`${v}${m.kind === "pct" ? "%" : ""}`, lang));
  const weeks = Math.ceil(days.length / 7), at = Math.min(back, Math.max(0, weeks - 1)), week = weekOf(days, at);
  if (!days.length) return <p className="ap-text text-ink-2">{t("pwNothing")}</p>;
  return (
    <div className="space-y-3" data-testid="days-graph">
      <div role="group" aria-label={title} className="ap-tabs !gap-2">{metrics.map((x) => <button key={x.key} type="button" className="ap-chip !border-0" aria-pressed={x.key === m.key} onClick={() => setKey(x.key)} data-testid={`metric-${x.key}`}>{x.label}</button>)}</div>
      <DayChart label={`${title}: ${m.label}`} value={picked} onChange={setPicked}
        bars={week.map((d) => { const b = barDay(d.day, lang); return { key: d.day, label: `${b.week}\n${b.date}`, title: digits(longDay(d.day, lang), lang), value: d[m.key] ?? 0, text: text(d[m.key]) }; })} />
      <div className="flex justify-between gap-3">
        <button type="button" className="ap-link disabled:opacity-40" disabled={at >= weeks - 1} onClick={() => { setBack(at + 1); setPicked(null); }} data-testid="days-before"><Glyph name="back" size={18} />{t("pwEarlier")}</button>
        <button type="button" className="ap-link" aria-expanded={table} onClick={() => setTable(!table)} data-testid="days-table">{t("asTable")}</button>
        <button type="button" className="ap-link disabled:opacity-40" disabled={at === 0} onClick={() => { setBack(at - 1); setPicked(null); }} data-testid="days-after">{t("pwLater")}<Glyph name="right" size={16} /></button>
      </div>
      {table && <Table head={[t("cashDay"), m.label]} align={["left", "right"]} rows={[...days].reverse().map((d) => [digits(longDay(d.day, lang), lang), text(d[m.key])])} />}
    </div>
  );
}
/** One month and the way to the ones before it. */
export function MonthPick({ month, today, onChange }: { month: string; today: string; onChange: (m: string) => void }) {
  const { t, lang } = useLang();
  const go = (n: number) => { const [y, m] = month.split("-").map(Number); onChange(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };
  return (
    <div className="flex items-center justify-between gap-2" data-testid="month-pick">
      <button type="button" className="ap-round" aria-label={t("pwEarlier")} onClick={() => go(-1)} data-testid="month-before"><Glyph name="back" size={20} /></button>
      <b className="ap-heading">{digits(new Date(`${month}-01T00:00:00Z`).toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }), lang)}</b>
      <button type="button" className="ap-round disabled:opacity-40" aria-label={t("pwLater")} disabled={month >= today.slice(0, 7)} onClick={() => go(1)} data-testid="month-after"><Glyph name="right" size={20} /></button>
    </div>
  );
}
