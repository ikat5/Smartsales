"use client";
import { PersonRing, PhotoRow, Segments } from "@/components/app/patterns";
import type { MissedReport } from "@/lib/dealerApp";
import { useLang, type Key } from "@/lib/i18n";
import { digits } from "@/lib/order";

export type Period = "day" | "week" | "month";
export function PeriodPick({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const { t } = useLang();
  return <Segments<Period> label={t("mrTitle")} value={value} onChange={onChange} testId="period" options={[{ value: "day", label: t("today") }, { value: "week", label: t("days7") }, { value: "month", label: t("days30") }]} />;
}

/** One row per salesman: planned, visited, missed and why. Shops moved from another day are counted apart. */
export function MissedRows({ d, dealers }: { d: MissedReport; dealers?: boolean }) {
  const { t, lang } = useLang();
  const say = (k: Key, v: Record<string, string | number>) => digits(t(k, v), lang);
  return <ul>{d.salesmen.map((m) => <li key={m.id}><PhotoRow testId="missed-row" name={m.name} lead={<PersonRing name={m.name} done={m.visited} all={m.planned} tone={m.missed ? "wait" : "good"} />}
    fact={<>{dealers && m.dealer && <span className="block">{m.dealer}</span>}{say("dayOf", { done: m.visited, n: m.planned })}{m.moved > 0 && `, ${say("mrMoved", { done: m.moved_visited, n: m.moved })}`}
      {Object.entries(m.reasons).map(([why, n]) => <span key={why} className="block">{t(`miss_${why}` as Key)}: {digits(String(n), lang)}</span>)}</>}
    right={<b className="ap-name shrink-0">{say("mrMissed", { n: m.missed })}</b>} /></li>)}</ul>;
}
