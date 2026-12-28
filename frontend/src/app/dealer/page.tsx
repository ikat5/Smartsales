"use client";
import Link from "next/link";
import { NewsBell } from "@/components/NewsBell";
import { useSession } from "@/components/Shell";
import { MenuRow } from "@/components/app/MeParts";
import { Glyph, type GlyphName } from "@/components/app/Glyph";
import { PersonRing, PhotoRow } from "@/components/app/patterns";
import { StatusPill } from "@/components/kit/status-pill";
import { Details, ErrorBox, Loading, Page } from "@/components/ui";
import { clock } from "@/lib/alerts";
import { ringTone } from "@/lib/appLook";
import type { Dealer } from "@/lib/dealers";
import { curve, questions } from "@/lib/dealerApp";
import type { DealerToday } from "@/lib/dealerOps";
import { useLang, type Key } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const MORE: [string, GlyphName, Key][] = [["/dealer/morning", "box", "moGoods"], ["/dealer/tips", "check", "tipTitle"], ["/dealer/emergencies", "warn", "emTitle"], ["/dealer/area", "map", "arTitle"], ["/dealer/company-account", "wallet", "caTitle"], ["/dealer/account", "shop", "accounts"], ["/dealer/missed", "route", "mrTitle"], ["/dealer/visits", "warn", "dvTitle"], ["/dealer/returns", "undo", "returns"], ["/dealer/shops", "shop", "shopRequests"], ["/dealer/messages", "bell", "msgTitle"], ["/dealer/receipts", "truck", "rcTitle"], ["/dealer/report", "receipt", "rpTitle"], ["/dealer/cash", "wallet", "cashBook"], ["/dealer/map", "map", "map"], ["/dealer/settings", "me", "meSettings"]];

/** The dealer's first page: today's sales, the four things done every day, the team. What waits comes below, each line with its page. */
export default function DealerTodayPage() {
  const { t, lang } = useLang();
  const { me } = useSession();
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
  const quick: [string, GlyphName, Key, number][] = [["/dealer/orders", "receipt", "orders", d.orders.waiting], ["/dealer/buy", "truck", "buyShort", 0], ["/dealer/plan", "route", "routesShort", asks], ["/dealer/closings", "hand", "tabClosing", d.closings]];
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
      <div className="ap-sheet"><div className="ap-screen !p-0 space-y-7" style={{ paddingBottom: "calc(24px + var(--menu, 64px))" }}>
        <nav aria-label={t("tdMore")} className="grid grid-cols-4 gap-1">
          {quick.map(([href, icon, key, count]) => <Link key={href} href={href} className="flex min-h-[84px] flex-col items-center gap-2 text-center text-sm font-medium" data-testid="quick"><span className="ap-quick"><Glyph name={icon} />{count > 0 && <b>{n(count)}</b>}</span>{t(key)}</Link>)}
        </nav>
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
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="ap-heading">{t("tdWaiting")}</h2><Link href="/dealer/plan" className="flex min-h-12 items-center gap-2 text-sm">{t("tdPlan")}<StatusPill status={d.plan_saved ? "good" : "watch"} label={t(d.plan_saved ? "tdPlanSaved" : "tdPlanOpen")} testId="plan-state" /></Link></div>
          {!waiting.length ? <p className="ap-text text-ink-2">{t("tdNothing")}</p> : <ul>
            {waiting.map(([href, key, value, urgent]) => <li key={key}><Link href={href} className="flex min-h-14 items-center justify-between gap-3 py-2" data-testid="waiting"><span className="min-w-0 break-words text-ink">{t(key)}</span><span className={`min-w-0 break-words text-right tabular-nums ${urgent ? "font-bold text-ink" : "text-ink-2"}`}>{value}</span></Link></li>)}
          </ul>}
        </section>
        <Details summary={t("tdMore")}><nav aria-label={t("tdMore")}>{MORE.map(([href, icon, key]) => <MenuRow key={href} href={href} icon={icon} label={t(key)} />)}</nav></Details>
      </div></div>
    </div>
  );
}
