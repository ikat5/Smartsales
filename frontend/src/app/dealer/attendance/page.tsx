"use client";
import { useState } from "react";
import { DaysGraph, MonthPick } from "@/components/app/DaysGraph";
import { Facts, RankBars } from "@/components/app/Numbers";
import { AppPage } from "@/components/app/AppPage";
import { PersonRing, PhotoRow } from "@/components/app/patterns";
import { StatusPill } from "@/components/kit/status-pill";
import { Details, Empty, ErrorBox, Loading, Select } from "@/components/ui";
import { clock12, longDay } from "@/lib/appLook";
import { monthDays, type Performance as Perf } from "@/lib/dealerDay";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import type { Status } from "@/lib/status";
import { useApi } from "@/lib/useApi";

type Day = { day: string; market: string; checked_in_at: string | null; ended_at: string | null; status: "on_time" | "late" | "absent" | "waiting"; outs: { at: string; back: string | null }[] };
type Attendance = { today: string; salesmen: { id: number; name: string; present: number; late: number; absent: number; outs: number; days: Day[] }[] };
const TONE: Record<Day["status"], Status> = { on_time: "good", late: "watch", waiting: "watch", absent: "problem" };

const METRICS: { key: "visited" | "orders" | "deliveries" | "delivered_qty" | "delivered_amount" | "collected"; label: Key; kind?: "money" }[] = [{ key: "visited", label: "pfVisited" }, { key: "orders", label: "pfOrders" }, { key: "deliveries", label: "pfDeliveries" }, { key: "delivered_qty", label: "pfQty" }, { key: "delivered_amount", label: "pfSales", kind: "money" }, { key: "collected", label: "pfMoney", kind: "money" }];
/** A month in numbers: who was there, everybody's days as a graph, and the salesmen next to each other. */
function Performance() {
  const { t, lang } = useLang();
  const today = dhakaToday();
  const [month, setMonth] = useState(today.slice(0, 7)), [by, setBy] = useState<(typeof METRICS)[number]["key"]>("visited"), [who, setWho] = useState(0);
  const [from, to] = monthDays(month, today);
  const { data: d, error, reload } = useApi<Perf>(`/trade/dealer/performance?date_from=${from}&date_to=${to}`);
  const n = (v: number) => digits(String(v), lang), metric = METRICS.find((m) => m.key === by)!, show = (v: number) => (metric.kind ? money(v, lang) : n(v));
  const man = d?.salesmen.find((m) => m.id === who), sums = man ? [man] : d?.salesmen ?? [];
  const all = (k: "present" | "late" | "leave" | "absent") => sums.reduce((s, m) => s + m[k], 0);
  return (
    <section className="space-y-5" data-testid="performance">
      <MonthPick month={month} today={today} onChange={setMonth} />
      {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what={t("attTitle")} /> : !d.salesmen.length ? null : <>
        <Select label={t("saSalesman")} value={who} onChange={setWho} testId="perf-man" options={[{ value: 0, label: t("saEveryone") }, ...d.salesmen.map((m) => ({ value: m.id, label: m.name }))]} />
        <dl className="grid grid-cols-4 gap-2" data-testid="perf-days">{([["pfPresent", all("present")], ["pfLate", all("late")], ["pfLeave", all("leave")], ["pfAbsent", all("absent")]] as [Key, number][]).map(([k, v]) => <div key={k} className="flex flex-col-reverse justify-end"><dt className="ap-detail">{t(k)}</dt><dd className="ap-heading">{n(v)}</dd></div>)}</dl>
        <p className="ap-detail">{t("pfNet")}</p>
        <DaysGraph key={`${month}-${who}`} title={t("pfDaily")} days={man ? man.days : d.days} metrics={METRICS.map((m) => ({ ...m, label: t(m.label) }))} />
        {!man && d.salesmen.length > 1 && <div className="space-y-3"><h2 className="ap-heading">{t("pfCompare")}</h2>
          <Select label={t("saFilter")} value={by} onChange={setBy} testId="perf-by" options={METRICS.map((m) => ({ value: m.key, label: t(m.label) }))} />
          <RankBars label={t("pfCompare")} rows={[...d.salesmen].sort((a, b) => b[by] - a[by]).map((m) => ({ key: m.id, name: m.name, value: m[by], text: show(m[by]) }))} /></div>}
        {man && <Facts rows={[[t("pfDone"), man.completion_pct === null ? "–" : n(man.completion_pct) + "%"], [t("pfVisited"), n(man.visited)], [t("pfOrders"), `${n(man.orders)} · ${money(man.sold, lang)}`], [t("pfDeliveries"), n(man.deliveries)], [t("pfQty"), n(man.delivered_qty)], [t("pfSales"), money(man.delivered_amount, lang)], [t("pfMoney"), money(man.collected, lang)], [t("pfReturns"), n(man.returns)]]} />}
      </>}
    </section>
  );
}

/** The hours of the own salesmen: start, end, and every time one left the market. */
export default function DealerAttendancePage() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<Attendance>("/trade/dealer/attendance");
  const n = (k: Parameters<typeof t>[0], v?: Record<string, string | number>) => digits(t(k, v), lang), time = (iso: string) => clock12(iso);
  const line = (d: Day) => (
    <li key={d.day} className="py-2" data-testid="att-day">
      <div className="flex items-center justify-between gap-3"><span className="ap-name min-w-0">{digits(longDay(d.day, lang), lang)}</span><StatusPill status={TONE[d.status]} label={t(`att_${d.status}`)} /></div>
      <p className="ap-detail">{[d.market, d.checked_in_at && n("attFrom", { time: time(d.checked_in_at) }), d.ended_at && n("attTo", { time: time(d.ended_at) })].filter(Boolean).join(", ")}</p>
      {d.outs.map((o) => <p key={o.at} className="ap-detail text-watch-700" data-testid="att-out">{n("attOut", { time: time(o.at) })}{o.back && `, ${n("attBack", { time: time(o.back) })}`}</p>)}
    </li>
  );
  return (
    <AppPage title={t("attTitle")} back="/dealer" ready={!!data || !!error}>
      <Performance />
      <p className="ap-detail">{t("attText")}</p>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("attTitle")} /> : !data.salesmen.length ? <Empty title={t("planNoMen")}>{t("planNoMenText")}</Empty> : data.salesmen.map((m) => (
        <section key={m.id} data-testid="att-man" className="space-y-2">
          <PhotoRow href={`/dealer/live?man=${m.id}`} name={m.name} lead={<PersonRing name={m.name} done={m.present} all={m.days.length} />} />
          {!m.days.length ? <p className="ap-detail">{t("attNone")}</p> : <>
            <dl className="ap-stats">{([["attDays", `${m.present}/${m.days.length}`], ["attLate", m.late], ["attOuts", m.outs]] as const).map(([k, v]) => <div key={k} className="flex flex-col-reverse justify-end"><dt className="ap-detail">{t(k)}</dt><dd className="ap-heading">{digits(String(v), lang)}</dd></div>)}</dl>
            <ul>{line(m.days[0])}</ul>
            {m.days.length > 1 && <Details summary={t("seeAll")}><ul>{m.days.slice(1).map(line)}</ul></Details>}
          </>}
        </section>
      ))}
    </AppPage>
  );
}
