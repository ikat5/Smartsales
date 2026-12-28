"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { PhotoRow } from "@/components/app/patterns";
import { WorkGraph } from "@/components/app/WorkGraph";
import { ErrorBox, Loading } from "@/components/ui";
import { clock12, longDay } from "@/lib/appLook";
import { orderStatusKey } from "@/lib/delivery";
import { useLang, type Key } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { goodsText, sumOf, weekOf, type DayDetail, type WorkDay } from "@/lib/pastDays";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

const WEEKS = 4;

/** What was done on one day: each shop with the time, the result and the goods. */
function Day({ day }: { day: string }) {
  const { t, lang } = useLang();
  const { data: d, error, reload } = useApi<DayDetail>(`/field/sr/history/${day}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!d) return <p className="ap-detail">{t("loading")}…</p>;
  const order = (o: DayDetail["orders"][number]) => <span key={o.id} className="block" data-testid="day-order">{digits(goodsText(o.items, 6), lang)} · {t(orderStatusKey(o.status))}</span>;
  const why = (w: string | null) => (w ? t(`why_${w}` as Key) : t("ordersEmpty"));
  const alone = d.orders.filter((o) => !d.visits.some((v) => v.shop_id === o.shop_id));
  const total = (shop: number) => d.orders.filter((o) => o.shop_id === shop && o.status !== "cancelled").reduce((s, o) => s + o.total, 0);
  return (
    <section data-testid="day-detail" className="space-y-5">
      <h2 className="ap-heading">{digits(longDay(day, lang), lang)}</h2>
      {!d.visits.length && !d.orders.length && !d.missed.length && <p className="ap-text text-ink-2">{t("pwNothing")}</p>}
      {d.visits.length > 0 && <ul>{d.visits.map((v) => { const mine = d.orders.filter((o) => o.shop_id === v.shop_id), first = d.visits.find((x) => x.shop_id === v.shop_id) === v;
        return <li key={v.id}><PhotoRow testId="day-visit" photo={{ name: v.shop }} name={v.shop} fact={<>{digits(clock12(v.at), lang)}{first && mine.length > 0 ? mine.map(order) : <span className="block">{why(v.outcome)}</span>}</>} right={first && mine.length > 0 && <b className="ap-name shrink-0">{money(total(v.shop_id), lang)}</b>} /></li>; })}</ul>}
      {alone.length > 0 && <div><h3 className="ap-name">{t("pwNoVisit")}</h3><ul>{alone.map((o) => <li key={o.id}><PhotoRow photo={{ name: o.shop }} name={o.shop} fact={order(o)} right={<b className="ap-name shrink-0">{money(o.total, lang)}</b>} /></li>)}</ul></div>}
      {d.missed.length > 0 && <div><h3 className="ap-name">{t("pwMissed")}</h3><ul>{d.missed.map((s) => <li key={s.id}><PhotoRow testId="day-missed" lead={<span className="text-watch-700"><Glyph name="moved" /></span>} name={s.name} /></li>)}</ul></div>}
    </section>
  );
}

function History() {
  const { t, lang } = useLang();
  const asked = useSearchParams().get("day");
  const { data, error, reload } = useApi<{ days: WorkDay[] }>(`/field/sr/history?days=${7 * WEEKS}`);
  const [back, setBack] = useState(0);
  const [picked, setPicked] = useState<string | null>(asked);
  if (error) return <LoadFailed error={error} onRetry={reload} />;
  if (!data) return <Loading what={t("pastWork")} />;
  const week = weekOf(data.days, back), day = week.find((d) => d.day === picked)?.day ?? week.at(-1)!.day;
  const sums: [string, string][] = [[t("pwShops"), digits(String(sumOf(week, "visited")), lang)], [t("orders"), digits(String(sumOf(week, "orders")), lang)], [t("pwSales"), money(sumOf(week, "sold"), lang)], [t("moMoney"), money(sumOf(week, "collected"), lang)]];
  return (
    <AppPage title={t("pastWork")} back="/sr">
      <WorkGraph days={week} value={day} onChange={setPicked} />
      <div className="flex justify-between gap-3">
        <button type="button" className="ap-link disabled:opacity-40" disabled={back >= WEEKS - 1} onClick={() => setBack(back + 1)} data-testid="week-before"><Glyph name="back" size={18} />{t("pwEarlier")}</button>
        <button type="button" className="ap-link disabled:opacity-40" disabled={back === 0} onClick={() => setBack(back - 1)} data-testid="week-after">{t("pwLater")}<Glyph name="right" size={16} /></button>
      </div>
      <dl className="grid grid-cols-2 gap-4" data-testid="week-sums">{sums.map(([k, v]) => <div key={k}><dt className="ap-detail">{k}</dt><dd className="ap-stat break-words">{v}</dd></div>)}</dl>
      <Day key={day} day={day} />
    </AppPage>
  );
}

/** The salesman's past days: a graph of seven days, and what was done on one of them. */
export default function HistoryPage() {
  return <Suspense fallback={<Loading />}><History /></Suspense>;
}
