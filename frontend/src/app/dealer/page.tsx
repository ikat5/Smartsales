"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { NewsBell } from "@/components/NewsBell";
import { useSession } from "@/components/Shell";
import { DayChart } from "@/components/app/DayChart";
import { Glyph } from "@/components/app/Glyph";
import { Btn, PersonRing, PhotoRow } from "@/components/app/patterns";
import { SetOffice } from "@/components/app/SetOffice";
import { Tiles, type Tile } from "@/components/app/Tiles";
import { StatusPill } from "@/components/kit/status-pill";
import { ErrorBox, Loading, Page } from "@/components/ui";
import { clock } from "@/lib/alerts";
import { api } from "@/lib/api";
import { longDay, ringTone } from "@/lib/appLook";
import { toDraft, toPlanPayload, type DayPlan } from "@/lib/dayPlan";
import type { Dealer } from "@/lib/dealers";
import { curve, questions } from "@/lib/dealerApp";
import type { DealerToday } from "@/lib/dealerOps";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { barDay, daysBefore } from "@/lib/pastDays";
import { useApi } from "@/lib/useApi";

/** One tap gives every salesman the suggested shops of today; the dealer changes them on the next page. */
function AssignBox({ done, onDone }: { done: boolean; onDone: () => void }) {
  const { t } = useLang();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function assign() {
    setBusy(true);
    setProblem(null);
    try {
      const plan = await api<DayPlan>(`/trade/dealer/day-plan?day=${dhakaToday()}`), json = toPlanPayload(plan.day, toDraft(plan));
      if (plan.status === "suggested" && json.salesmen.length) { // an empty list is no route: the dealer fills it on the next page
        await api("/trade/dealer/day-plan", { method: "PUT", json });
        toast.success(t("routeSent"));
        onDone();
      }
      router.push("/dealer/plan");
    } catch (e) { setProblem((e as Error).message); setBusy(false); }
  }
  return (
    <section className={done ? "ap-now !mx-0 space-y-2 !p-4" : "ap-need space-y-3"} data-testid="assign-box">
      <div><h2 className="ap-heading">{t("todayRoute")}</h2><p className="ap-text text-ink">{t(done ? "assignedYes" : "assignedNo")}</p></div>
      {problem && <ErrorBox error={problem} />}
      {!done && <Btn icon="route" onClick={assign} loading={busy} testId="assign-now">{t("assignRoute")}</Btn>}
      <Link href="/dealer/plan" className="ap-link">{t("seeRoute")}</Link>
    </section>
  );
}

/** The dealer's first page: today's sales, every function as a box, the team, the sales of the week. What waits comes below, each line with its page. */
export default function DealerTodayPage() {
  const { t, lang } = useLang();
  const { me } = useSession();
  const [picked, setPicked] = useState<string | null>(null);
  const { data: d, error, reload } = useApi<DealerToday>(me.dealer_id ? "/trade/dealer/today" : null);
  const profile = useApi<Dealer>(me.dealer_id ? `/trade/dealers/${me.dealer_id}` : null).data; // only the name; the page works without it
  if (!me.dealer_id) return <Page title={t("today")}><ErrorBox error={t("dealerNotLinked")} /></Page>;
  if (error) return <Page title={t("today")}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!d) return <Loading what={t("today")} />;
  const n = (v: number) => digits(String(v), lang), sales = d.sales, asks = questions(d.asks ?? []).length;
  const diff = sales ? sales.today - sales.week_ago : 0, line = sales && curve(sales.days, 360, 52);
  const waiting: [string, Key, string, boolean][] = ([
    ["/dealer/orders", "tdAnswer", d.orders.waiting && n(d.orders.waiting), true],
    ["/dealer/orders", "tdLate", d.orders.late && n(d.orders.late), true],
    ["/dealer/orders", "tdToday", d.orders.today && n(d.orders.today), false],
    ["/dealer/dues", "tdDue", d.money.due_shops && digits(t("tdDueText", { n: d.money.due_shops, amount: money(d.money.due, lang) }), lang), false],
    ["/dealer/messages", "tdMessages", d.messages && n(d.messages), true],
    ["/dealer/receipts", "tdReceipts", d.receipts && n(d.receipts), true],
    ["/dealer/visits", "dvTitle", d.doubtful && n(d.doubtful), true],
    ["/dealer/returns", "tdReturns", d.returns && n(d.returns), true],
    ["/dealer/morning", "moDiffer", d.morning && n(d.morning), true],
    ["/dealer/closings", "tdClosings", d.closings && n(d.closings), true],
    ["/dealer/shops", "shopRequests", d.new_shops && n(d.new_shops), false],
    ["/dealer/stock", "tdLow", d.stock.low.length && d.stock.low.slice(0, 3).join(", ") + (d.stock.low.length > 3 ? ` +${n(d.stock.low.length - 3)}` : ""), true],
  ] as [string, Key, string | 0, boolean][]).filter((x): x is [string, Key, string, boolean] => !!x[2]);
  const tiles: Tile[] = [
    { href: "/dealer/orders", icon: "receipt", label: t("orders"), tone: "green", count: d.orders.waiting },
    { href: "/dealer/plan", icon: "route", label: t("routesShort"), tone: "navy", count: asks },
    { href: "/dealer/attendance", icon: "timer", label: t("attTitle"), tone: "green" },
    { href: "/dealer/closings", icon: "hand", label: t("tabClosing"), tone: "sun", count: d.closings },
    { href: "/dealer/buy", icon: "truck", label: t("buyShort"), tone: "green" },
    { href: "/dealer/account", icon: "shop", label: t("accounts"), tone: "navy" },
    { href: "/dealer/returns", icon: "undo", label: t("returns"), tone: "rose", count: d.returns },
    { href: "/dealer/morning", icon: "box", label: t("moGoods"), tone: "sun", count: d.morning },
    { href: "/dealer/report", icon: "book", label: t("rpTitle"), tone: "green" },
    { href: "/dealer/shops", icon: "plus", label: t("shopRequests"), tone: "navy", count: d.new_shops },
    { href: "/dealer/messages", icon: "bell", label: t("msgTitle"), tone: "sun", count: d.messages },
    { href: "/dealer/receipts", icon: "check", label: t("rcTitle"), tone: "green", count: d.receipts },
    { href: "/dealer/company-account", icon: "wallet", label: t("caTitle"), tone: "navy" },
    { href: "/dealer/cash", icon: "cash", label: t("cashBook"), tone: "green" },
    { href: "/dealer/missed", icon: "moved", label: t("mrTitle"), tone: "rose" },
    { href: "/dealer/visits", icon: "alert", label: t("dvTitle"), tone: "rose", count: d.doubtful },
    { href: "/dealer/emergencies", icon: "warn", label: t("emTitle"), tone: "rose", count: d.emergencies?.length },
    { href: "/dealer/area", icon: "map", label: t("arTitle"), tone: "navy" },
    { href: "/dealer/map", icon: "go", label: t("map"), tone: "green" },
    { href: "/dealer/tips", icon: "up", label: t("tipTitle"), tone: "sun" },
    { href: "/dealer/settings", icon: "me", label: t("meSettings"), tone: "navy" },
  ];
  const week = (sales?.days ?? []).slice(-7).map((v, i, all) => {
    const day = daysBefore(d.day, all.length - 1 - i), b = barDay(day, lang);
    return { key: day, label: `${b.week}\n${b.date}`, title: digits(longDay(day, lang), lang), value: v, text: money(v, lang) };
  });
  return (
    <div data-ready="1">
      <div className="ap-head relative !pb-24">
        <div className="mx-auto max-w-[600px]">
          <div className="flex min-h-12 items-center justify-between gap-3"><h1 className="ap-heading min-w-0 truncate">{profile?.name ?? t("today")}</h1><NewsBell role="dealer" /></div>
          {sales && <><p className="ap-text opacity-85">{t("salesToday")}</p><p className="ap-figure" data-testid="sales-today">{money(sales.today, lang)}</p>
            <p className="ap-detail !text-inherit opacity-85">{diff === 0 ? t("salesSame") : t(diff > 0 ? "salesMore" : "salesLess", { amount: money(Math.abs(diff), lang) })}</p></>}
        </div>
        {line && <svg viewBox="0 0 360 104" preserveAspectRatio="none" className="ap-curve" aria-hidden><path d={line.area} fill="var(--navy-700)" /><path d={line.line} fill="none" stroke="var(--navy-100)" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>}
      </div>
      <div className="ap-sheet"><div className="ap-screen !px-0 !pt-0 space-y-7" style={{ paddingBottom: "calc(24px + var(--menu, 64px))" }}>
        {d.office === false && <SetOffice />}
        {d.assigned_today !== undefined && d.salesmen.length > 0 && !(d.holiday && !d.assigned_today) && <AssignBox done={d.assigned_today} onDone={reload} />}
        <Tiles items={tiles} label={t("homeTab")} />
        {d.holiday && <p className="ap-text text-ink" data-testid="holiday">{t("holToday", { name: d.holiday })}</p>}
        {!!d.emergencies?.length && (
          <section><h2 className="ap-heading">{t("tdProblems")}</h2><ul>
            {d.emergencies.map((e) => <li key={e.id}><PhotoRow testId="emergency-row" href={`/dealer/emergencies?id=${e.id}`} name={e.salesman} lead={<span className="text-watch-700"><Glyph name="warn" /></span>}
              fact={<>{t(`emt_${e.type}`)} · {digits(clock(e.reported_at), lang)}<span className="block">{t(`ems_${e.status}`)}</span></>} right={<Glyph name="right" size={18} />} /></li>)}
          </ul></section>
        )}
        {!d.emergencies && !!d.problems?.length && (
          <section><h2 className="ap-heading">{t("tdProblems")}</h2><ul>
            {d.problems.map((p) => <li key={p.ts + p.salesman} data-testid="problem"><PhotoRow name={p.salesman} lead={<span className="text-watch-700"><Glyph name="warn" /></span>} fact={<>{t(`prob_${p.what}`)} · {digits(clock(p.ts), lang)}{p.note && <span className="block break-words">{p.note}</span>}</>}
              right={p.phone ? <a className="ap-round bg-[var(--c-soft)] text-[var(--c-text,var(--c))]" aria-label={t("call")} href={`tel:${p.phone}`}><Glyph name="phone" /></a> : undefined} /></li>)}
          </ul></section>
        )}
        <section>
          <div className="flex items-center justify-between gap-3"><h2 className="ap-heading">{t("yourTeam")}</h2><Link href="/dealer/live" className="ap-link">{t("rtMap")}</Link></div>
          {!d.salesmen.length ? <p className="ap-text">{t("planNoMenText")}</p> : <ul>
            {d.salesmen.map((m) => <li key={m.id ?? m.name}><PhotoRow testId="man" href={m.id ? `/dealer/live?man=${m.id}` : "/dealer/live"} name={m.name} lead={<PersonRing name={m.name} done={m.visited} all={m.shops} tone={m.market ? ringTone(m.visited, m.shops, false, !!m.checked_in_at) : undefined} />}
              fact={!m.market ? t("tdMenOff") : !m.checked_in_at ? t("tdMenNot") : digits(t("dayOf", { done: m.visited, n: m.shops }), lang) + (m.ended ? `, ${t("tdMenEnded")}` : "")} right={<Glyph name="right" size={18} />} /></li>)}
          </ul>}
        </section>
        {week.length > 1 && <section className="space-y-3"><h2 className="ap-heading">{t("salesDays")}</h2><DayChart label={t("salesDays")} bars={week} value={picked} onChange={setPicked} /></section>}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="ap-heading">{t("tdWaiting")}</h2><Link href="/dealer/plan" className="flex min-h-12 items-center gap-2 text-sm">{t("tdPlan")}<StatusPill status={d.plan_saved ? "good" : "watch"} label={t(d.plan_saved ? "tdPlanSaved" : "tdPlanOpen")} testId="plan-state" /></Link></div>
          {!waiting.length ? <p className="ap-text text-ink-2">{t("tdNothing")}</p> : <ul>
            {waiting.map(([href, key, value, urgent]) => <li key={key}><Link href={href} className="flex min-h-14 items-center justify-between gap-3 py-2" data-testid="waiting"><span className="min-w-0 break-words text-ink">{t(key)}</span><span className={`min-w-0 break-words text-right tabular-nums ${urgent ? "font-bold text-ink" : "text-ink-2"}`}>{value}</span></Link></li>)}
          </ul>}
        </section>
      </div></div>
    </div>
  );
}
