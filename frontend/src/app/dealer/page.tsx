"use client";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { useSession } from "@/components/Shell";
import { StatusPill } from "@/components/kit/status-pill";
import { Card, ErrorBox, LinkButton, Loading, Page } from "@/components/ui";
import { clock } from "@/lib/alerts";
import type { DealerToday } from "@/lib/dealerOps";
import { useLang, type Key } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const MORE: [string, Key][] = [["/dealer/live", "liveTitle"], ["/dealer/account", "accounts"], ["/dealer/returns", "returns"], ["/dealer/closings", "tdClosings"], ["/dealer/shops", "shopRequests"], ["/dealer/messages", "msgTitle"], ["/dealer/receipts", "rcTitle"], ["/dealer/report", "rpTitle"], ["/dealer/cash", "cashBook"], ["/dealer/map", "map"]];

/** The dealer's first page: what waits for an answer, each line a link to the page that settles it. */
export default function DealerTodayPage() {
  const { t, lang } = useLang();
  const { me } = useSession();
  const { data: d, error, reload } = useApi<DealerToday>(me.dealer_id ? "/trade/dealer/today" : null);
  if (!me.dealer_id) return <Page title={t("today")}><ErrorBox error={t("dealerNotLinked")} /></Page>;
  if (error) return <Page title={t("today")}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!d) return <Loading what={t("today")} />;
  const n = (v: number) => digits(String(v), lang);
  const waiting: [string, Key, string, boolean][] = ([
    ["/dealer/orders", "tdAnswer", d.orders.waiting && n(d.orders.waiting), true],
    ["/dealer/orders", "tdLate", d.orders.late && n(d.orders.late), true],
    ["/dealer/orders", "tdToday", d.orders.today && n(d.orders.today), false],
    ["/dealer/dues", "tdDue", d.money.due_shops && digits(t("tdDueText", { n: d.money.due_shops, amount: money(d.money.due, lang) }), lang), false],
    ["/dealer/messages", "tdMessages", d.messages && n(d.messages), true],
    ["/dealer/receipts", "tdReceipts", d.receipts && n(d.receipts), true],
    ["/dealer/returns", "tdReturns", d.returns && n(d.returns), true],
    ["/dealer/closings", "tdClosings", d.closings && n(d.closings), true],
    ["/dealer/shops", "shopRequests", d.new_shops && n(d.new_shops), false],
    ["/dealer/stock", "tdLow", d.stock.low.length && d.stock.low.slice(0, 3).join(", ") + (d.stock.low.length > 3 ? ` +${n(d.stock.low.length - 3)}` : ""), true],
  ] as [string, Key, string | 0, boolean][]).filter((x): x is [string, Key, string, boolean] => !!x[2]);
  return (
    <Page title={t("today")}>
      {!!d.problems?.length && (
        <Card title={t("tdProblems")}>
          <ul className="divide-y divide-hairline">
            {d.problems.map((p) => (
              <li key={p.ts + p.salesman} className="py-3 text-base" data-testid="problem">
                <div className="font-medium text-ink">{p.salesman} · {t(`prob_${p.what}`)} · {digits(clock(p.ts), lang)}</div>
                {p.note && <p className="break-words text-ink">{p.note}</p>}
                {p.phone && <a className="inline-flex min-h-12 items-center underline" href={`tel:${p.phone}`}>{t("call")}</a>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title={t("tdWaiting")}>
        {!waiting.length ? <p className="text-base text-ink-2">{t("tdNothing")}</p> : (
          <ul className="divide-y divide-hairline">
            {waiting.map(([href, key, value, urgent]) => (
              <li key={key}>
                <Link href={href} className="flex min-h-14 items-center justify-between gap-3 py-2 text-base active:bg-subtle" data-testid="waiting">
                  <span className="min-w-0 break-words text-ink">{t(key)}</span>
                  <span className="flex min-w-0 items-center gap-2"><span className={`break-words text-right tabular-nums ${urgent ? "font-semibold text-ink" : "text-ink-2"}`}>{value}</span><Icon name="arrow" className="h-5 w-5 shrink-0 text-ink-3" /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t("tdPlan")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StatusPill status={d.plan_saved ? "good" : "watch"} label={t(d.plan_saved ? "tdPlanSaved" : "tdPlanOpen")} testId="plan-state" />
          <LinkButton href="/dealer/plan" kind="secondary" size="lg">{t("dayPlan")}</LinkButton>
        </div>
      </Card>
      <Card title={t("tdMen")}>
        {!d.salesmen.length ? <p className="text-base text-ink-2">{t("planNoMenText")}</p> : (
          <ul className="divide-y divide-hairline">
            {d.salesmen.map((m) => (
              <li key={m.name} className="flex flex-wrap items-center justify-between gap-2 py-3 text-base" data-testid="man">
                <div className="min-w-0"><div className="break-words font-medium text-ink">{m.name}</div>
                  <div className="text-ink-2">{m.market ? `${m.market} · ${digits(t("tdMenShops", { done: m.visited, all: m.shops }), lang)}` : t("tdMenOff")}</div></div>
                {m.market && <StatusPill status={m.checked_in_at ? "good" : "watch"} label={t(m.ended ? "tdMenEnded" : m.checked_in_at ? "tdMenWorking" : "tdMenNot")} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t("tdMore")}>
        <nav aria-label={t("tdMore")} className="grid gap-2 sm:grid-cols-2">
          {MORE.map(([href, key]) => <LinkButton key={href} href={href} kind="secondary" size="lg">{t(key)}</LinkButton>)}
        </nav>
      </Card>
    </Page>
  );
}
