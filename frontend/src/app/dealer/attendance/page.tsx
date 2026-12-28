"use client";
import { AppPage } from "@/components/app/AppPage";
import { PersonRing, PhotoRow } from "@/components/app/patterns";
import { StatusPill } from "@/components/kit/status-pill";
import { Details, Empty, ErrorBox, Loading } from "@/components/ui";
import { clock12, longDay } from "@/lib/appLook";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import type { Status } from "@/lib/status";
import { useApi } from "@/lib/useApi";

type Day = { day: string; market: string; checked_in_at: string | null; ended_at: string | null; status: "on_time" | "late" | "absent" | "waiting"; outs: { at: string; back: string | null }[] };
type Attendance = { today: string; salesmen: { id: number; name: string; present: number; late: number; absent: number; outs: number; days: Day[] }[] };
const TONE: Record<Day["status"], Status> = { on_time: "good", late: "watch", waiting: "watch", absent: "problem" };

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
    <AppPage title={t("attTitle")} intro={t("attText")} back="/dealer" ready={!!data || !!error}>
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
