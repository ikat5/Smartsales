"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useOutbox } from "@/components/Outbox";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { Btn, Foot, MovedTag, Photo, StopDot } from "@/components/app/patterns";
import { Empty, Loading, Notice, Page } from "@/components/ui";
import { api } from "@/lib/api";
import { clock12 } from "@/lib/appLook";
import { clock } from "@/lib/alerts";
import { useLang } from "@/lib/i18n";
import { digits, type Plan } from "@/lib/order";
import { keepCopy } from "@/lib/outbox";
import { dotState, isDone, jobsText, movedCount, nextStop, stopsOf, type Stop } from "@/lib/srDay";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";
import { RouteChanged } from "../RouteChanged";

/** Today's shops in walking order: what is done, the next one, the rest. */
export default function ShopsPage() {
  const { t, lang } = useLang();
  const plan = useApi<Plan>("/field/sr/routes");
  const [showDone, setShowDone] = useState(false);
  const waiting = new Set(useOutbox().map((i) => i.shop));
  const loaded = plan.copyOf ? undefined : plan.data;
  const stops = useMemo(() => stopsOf(plan.data), [plan.data]);
  useEffect(() => { // keep the orders to deliver on the phone too: at the shop there may be no internet
    const ids = stopsOf(loaded).flatMap((s) => s.orders ?? []).filter((o) => o.status !== "requested").map((o) => o.id);
    void (async () => { for (const id of ids.slice(0, 40)) await api(`/field/sr/orders/${id}`).then((d) => keepCopy(`/field/sr/orders/${id}`, d), () => undefined); })();
  }, [loaded]);

  if (plan.error) return <LoadFailed error={`${t("shopsError")} ${plan.error}`} onRetry={plan.reload} />;
  if (!plan.data) return <Loading what={t("shops")} />;
  if (!plan.data.market) return <Page title={t("rtTitle")}><Empty title={t("todayEmpty")}>{t("todayEmptyText")}</Empty></Page>;
  const next = nextStop(stops), done = stops.filter(isDone), left = stops.filter((s) => !isDone(s)), moved = movedCount(stops);
  const last = done.map((s) => s.visit_ts).filter(Boolean).sort().at(-1);
  const row = (s: Stop) => {
    const now = s.id === next?.id, state = dotState(s, next), name = s.name ?? s.owner_name ?? "";
    return (
      <li key={s.id} data-testid="shop-row" className={now ? "ap-now" : ""}>
        <Link href={`/sr/shops/visit?shop=${s.id}`} className="flex min-h-[66px] items-center gap-4 py-2" data-testid="open-shop">
          <StopDot n={stops.indexOf(s) + 1} state={state} />
          <span className="min-w-0 flex-1"><span className="ap-name block break-words">{name}</span><span className="ap-detail block break-words">{jobsText(s, lang)}</span>
            {waiting.has(s.id) && <span className="ap-tag" data-tone="wait" data-testid="shop-waiting"><Glyph name="mobile" size={14} />{t("offShop")}</span>}
            {now && <MovedTag days={s.missed_days ?? 0} />}</span>
          {now ? <Photo name={name} path={s.picture} /> : <MovedTag days={s.missed_days ?? 0} />}
        </Link>
        {now && <div className="-mt-3 text-right"><Link href={`/sr/shops/visit?shop=${s.id}`} className="ap-link">{t(s.status === "open" ? "continueVisit" : "goShop")}</Link></div>}
      </li>
    );
  };
  return (
    <AppPage title={t("rtTitle")} action={<Link href="/sr/day-end" className="ap-link shrink-0" data-testid="finish-day">{t("finishDay")}</Link>}
      intro={digits(moved ? t("rtSub", { n: stops.length - moved, m: moved }) : t("rtSub0", { n: stops.length }), lang)}>
      {plan.copyOf && <Notice kind="warn">{t("offCopy", { time: digits(clock(new Date(plan.copyOf).toISOString()), lang) })}</Notice>}
      <RouteChanged stops={stops} fresh={!plan.copyOf} />
      <ol>
        {done.length > 0 && (
          <li>
            <button type="button" className="flex min-h-[66px] w-full items-center gap-4 py-2 text-left" aria-expanded={showDone} onClick={() => setShowDone(!showDone)} data-testid="show-done">
              <StopDot n={done.length} state="done" />
              <span className="flex-1"><span className="ap-name block">{digits(t("rtDone", { n: done.length }), lang)}</span>{last && <span className="ap-detail block">{digits(t("rtLast", { time: clock12(last) }), lang)}</span>}</span>
              <span className={showDone ? "rotate-180" : ""}><Glyph name="down" size={20} /></span>
            </button>
          </li>
        )}
        {showDone && done.map(row)}
        {left.map(row)}
      </ol>
      <Foot><Btn kind="soft" icon="map" href="/sr">{t("rtMap")}</Btn></Foot>
    </AppPage>
  );
}
