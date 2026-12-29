"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useOutbox } from "@/components/Outbox";
import { PingStatus } from "@/components/PingStatus";
import { SrRouteMap, type Goal } from "@/components/SrRouteMap";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { DayGoods } from "@/components/app/DayGoods";
import { Btn, MovedTag, Photo, StopDot } from "@/components/app/patterns";
import { Empty, ErrorBox, Loading, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { clock } from "@/lib/alerts";
import { clock12, longDay } from "@/lib/appLook";
import { checkInMessage, isCheckedIn, type CheckInReply } from "@/lib/checkin";
import type { MyClosing } from "@/lib/dealerOps";
import { orderStatusKey } from "@/lib/delivery";
import { translate, useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import type { GeoProblem } from "@/lib/location";
import { digits, money, type Plan } from "@/lib/order";
import { keepCopy } from "@/lib/outbox";
import { goodsText } from "@/lib/pastDays";
import { appBridge, inPhoneApp, oneLang } from "@/lib/phoneApp";
import { progress, type RouteMap } from "@/lib/routeMap";
import { dotState, isDone, lateOrders, movedCount, nextStop, readyOrders, stopsOf, type Stop } from "@/lib/srDay";
import { initials } from "@/lib/supply";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { useAppWork } from "@/lib/useAppWork";
import { getPosition } from "@/lib/useLocation";
import type { SrToday } from "../DayState";
import { EmergencyLine } from "../EmergencyLine";
import { Interrupted } from "../Interrupted";
import { LoadFailed } from "../LoadFailed";
import { RouteChanged } from "../RouteChanged";

/** Daily work: the date, the map, one next step (start, the next shop, or finish), and today's shops with their orders in walking order. */
export default function DailyWorkPage() {
  const { t, lang } = useLang();
  const today = useApi<SrToday>("/field/sr/today");
  const route = useApi<RouteMap>("/field/sr/route-map");
  const plan = useApi<Plan>("/field/sr/routes");
  const app = useAppWork(); // Start and End work of the Android app; null in a browser and in an older app, which has its own bar
  const phoneApp = inPhoneApp(); // the Android app checks in and sends the position itself
  const demo = !!route.data?.demo && !phoneApp; // the clicks give the position, so the GPS must not
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<CheckInReply | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const goods = useApi<MyClosing>(today.data?.attendance ? "/field/sr/closing" : null); // the goods of the day; the list works without them
  const outbox = useOutbox(), waiting = new Set(outbox.map((i) => i.shop));
  const loaded = plan.copyOf ? undefined : plan.data;
  const stops = useMemo(() => stopsOf(plan.data), [plan.data]);
  useEffect(() => { // keep the orders to deliver on the phone too: at the shop there may be no internet
    const ids = stopsOf(loaded).flatMap((s) => s.orders ?? []).filter((o) => o.status !== "requested").map((o) => o.id);
    void (async () => { for (const id of ids.slice(0, 40)) await api(`/field/sr/orders/${id}`).then((d) => keepCopy(`/field/sr/orders/${id}`, d), () => undefined); })();
  }, [loaded]);
  const refresh = route.reload, again = today.reload, working = !!today.data?.attendance && !today.data.ended_at;
  useEffect(() => { // the line on the map grows while the salesman works
    if (!working) return;
    const id = setInterval(() => document.visibilityState === "visible" && refresh(), 30_000);
    return () => clearInterval(id);
  }, [working, refresh]);
  const morePlan = plan.reload, waits = !!plan.data && !plan.data.market && !!today.data && !today.data.market;
  useEffect(() => { // the dealer has not assigned a route: look again, so that it appears by itself
    if (!waits) return;
    const id = setInterval(() => { if (document.visibilityState === "visible") { again(); refresh(); } }, 30_000);
    return () => clearInterval(id);
  }, [waits, again, refresh]);
  useRefresh(ORDERS_MS, morePlan, goods.reload); // an order that a shop sends now
  const appState = app?.state;
  useEffect(() => { if (appState) { again(); refresh(); } }, [appState, again, refresh]); // the app started or ended the work

  async function checkIn() {
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<CheckInReply>("/field/sr/check-in", { method: "POST", json: await getPosition() });
      setReply(r);
      if (isCheckedIn(r)) today.reload();
    } catch (e) {
      // getPosition rejects with the name of a text; the server's own messages (409) are already readable
      setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (today.error && plan.error) return <LoadFailed error={`${t("loadError")} ${today.error}`} onRetry={() => { today.reload(); plan.reload(); }} />;
  if (plan.error) return <LoadFailed error={`${t("shopsError")} ${plan.error}`} onRetry={plan.reload} />;
  if (!plan.data || (!today.data && !today.error) || (!route.data && !route.error)) return <Loading what={t("dailyWork")} />;
  const d = today.data, at = d?.attendance, date = digits(longDay(dhakaToday(), lang), lang);
  if (!plan.data.market && !d?.market) return (
    <AppPage title={t("dailyWork")} intro={date}>
      <EmergencyLine />
      <div data-testid="no-shops"><Empty title={d?.holiday ? t("holToday", { name: d.holiday }) : t("noRouteToday")}>{t(d?.holiday ? "holText" : "noShopsGivenText")}</Empty></div>
      <Btn kind="soft" icon="receipt" href="/sr/new-order">{t("shopOrder")}</Btn>
    </AppPage>
  );
  const market = d?.market ?? plan.data.market?.name ?? "", startAt = d?.start ?? market;
  const next = nextStop(stops), done = stops.filter(isDone), left = stops.filter((s) => !isDone(s)), moved = movedCount(stops);
  const day = dhakaToday(), inDue = stops.filter((s) => (s.owed ?? 0) > 0), late = stops.reduce((n, s) => n + lateOrders(s, day).length, 0);
  /** What waits at a shop, each kind in its own colour: old due red, late delivery blue, today's delivery green, moved from an earlier day orange. */
  const tags = (s: Stop) => {
    const old = lateOrders(s, day).length, now = readyOrders(s).length - old, owed = s.owed ?? 0;
    return (
      <span className="mt-1 flex flex-wrap gap-1.5">
        {owed > 0 && <span className="ap-tag" data-tone="bad" data-testid="tag-due"><Glyph name="cash" size={14} />{digits(t("tagDue", { collect: t("jobCollect", { amount: money(owed, lang) }) }), lang)}</span>}
        {old > 0 && <span className="ap-tag" data-tone="navy" data-testid="tag-late"><Glyph name="truck" size={14} />{digits(t("tagLate", { n: old }), lang)}</span>}
        {now > 0 && <span className="ap-tag" data-tone="good" data-testid="tag-today"><Glyph name="truck" size={14} />{digits(t("jobDeliver", { n: now }), lang)}</span>}
        <MovedTag days={s.missed_days ?? 0} tone="wait" />
      </span>
    );
  };
  const last = done.map((s) => s.visit_ts).filter(Boolean).sort().at(-1);
  const row = (s: Stop, at?: number, choose?: (shop: number) => void) => {
    const now = s.id === (at ?? next?.id), name = s.name ?? s.owner_name ?? "";
    return (
      <li key={s.id} data-testid="shop-row" className={now ? "ap-now" : "flex items-center gap-1"}>
        <Link href={`/sr/shops/visit?shop=${s.id}`} className="flex min-h-[66px] min-w-0 flex-1 items-center gap-4 py-2" data-testid="open-shop">
          <StopDot n={stops.indexOf(s) + 1} state={now ? "now" : dotState(s, null)} />
          <span className="min-w-0 flex-1"><span className="ap-name block break-words">{name}</span>{!s.only_jobs && <span className="ap-detail block break-words">{t("jobOrder")}</span>}{(s.address || s.phone) && <span className="ap-detail block break-words">{[s.address, s.phone && digits(s.phone, lang)].filter(Boolean).join(" · ")}</span>}{tags(s)}
            {s.promised_day && (s.owed ?? 0) > 0 && <span className="ap-detail block">{t("paysOn", { day: digits(readableDay(s.promised_day, day, lang) || s.promised_day, lang) })}</span>}
            {s.orders?.map((o) => <span key={o.id} className="ap-detail block break-words" data-testid="stop-order"><b className="text-ink">{digits(goodsText(o.items) || o.order_no, lang)}</b> · {money(o.left_total ?? o.total, lang)} · {t(orderStatusKey(o.status))} · {digits(readableDay(o.delivery_day, day, lang) || o.delivery_day, lang)}</span>)}
            {waiting.has(s.id) && <span className="ap-tag" data-tone="wait" data-testid="shop-waiting"><Glyph name="mobile" size={14} />{t("offShop")}</span>}</span>
          {now && <Photo name={name} path={s.picture} />}
        </Link>
        {choose && !now && !isDone(s) && <button type="button" className="ap-round" aria-label={t("goFirst", { shop: name })} onClick={() => { choose(s.id); window.scrollTo({ top: 0, behavior: "smooth" }); }} data-testid="go-first"><Glyph name="go" size={20} /></button>}
        {now && <div className="-mt-3 text-right"><Link href={`/sr/shops/visit?shop=${s.id}`} className="ap-link">{t(s.status === "open" ? "continueVisit" : "goShop")}</Link></div>}
      </li>
    );
  };
  const list = (at?: number, choose?: (shop: number) => void) => !stops.length ? <div data-testid="no-shops"><Empty title={t("noRouteToday")}>{t("noShopsGivenText")}</Empty></div> : (
    <section>
      <h2 className="ap-heading">{digits(t("todayShops", { n: stops.length }), lang)}</h2>
      {moved > 0 && <p className="ap-detail">{digits(t("rtSub", { n: stops.length - moved, m: moved }), lang)}</p>}
      <p className="ap-detail">{t("orderFree")}</p>
      {(inDue.length > 0 || late > 0) && <div className="flex flex-wrap gap-1.5 py-2" data-testid="old-work">
        {inDue.length > 0 && <span className="ap-tag" data-tone="bad"><Glyph name="cash" size={14} />{digits(t("sumDue", { amount: money(inDue.reduce((n, s) => n + s.owed!, 0), lang), n: inDue.length }), lang)}</span>}
        {late > 0 && <span className="ap-tag" data-tone="navy"><Glyph name="truck" size={14} />{digits(t("tagLate", { n: late }), lang)}</span>}
      </div>}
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
        {showDone && done.map((s) => row(s, at))}
        {left.map((s) => row(s, at, choose))}
      </ol>
    </section>
  );
  const carried = goods.data?.today && <section className="space-y-2"><h2 className="ap-heading">{t("dgTitle")}</h2><DayGoods goods={goods.data.today.goods} /></section>;
  const notes = (<>
    {plan.copyOf && <Notice kind="warn">{t("offCopy", { time: digits(clock(new Date(plan.copyOf).toISOString()), lang) })}</Notice>}
    <RouteChanged stops={stops} fresh={!plan.copyOf} />
    {reply && <Notice kind={reply.result === "too_far" || reply.status === "late" ? "warn" : "info"}><span data-testid="check-in-reply">{digits(checkInMessage(reply, lang), lang)}</span></Notice>}
    {problem && <ErrorBox error={problem} />}
    <EmergencyLine />
  </>);
  const start = (word: "startWork" | "startAgain") => app && <Btn icon="go" kind={word === "startAgain" ? "soft" : undefined} onClick={() => appBridge()?.startWork?.()} loading={app.busy} testId="start-work">{t(word)}</Btn>;
  const allDone = <><div><h2 className="ap-heading">{t("allDone")}</h2><p className="ap-detail">{t("allDoneText")}</p></div><Btn href="/sr/closing" testId="finish-day">{t("goGoods")}</Btn></>;

  /** One main button for the moment; End work is there only after the start. */
  const step = (goal: Goal | null) => {
    const stop = goal?.shop ? stops.find((s) => s.id === goal.shop!.id) : undefined;
    const orders = stop ? readyOrders(stop).length : 0, owed = stop?.owed ?? 0;
    const place = goal && (
      <div className="flex items-center gap-4" data-testid="way">
        <Photo name={goal.name} path={goal.shop?.picture} size={82} />
        <div className="min-w-0"><MovedTag days={goal.shop?.missed_days ?? 0} /><h2 className="ap-heading break-words">{goal.name}</h2><div className="ap-detail">{goal.way}</div></div>
      </div>
    );
    return (
      <div className="space-y-4">
        {working && route.data?.shops && <Interrupted route={route.data} />}
        {d?.ended_at ? (
          <><div data-testid="work-ended"><h2 className="ap-heading">{t("workEnded")}</h2><p className="ap-detail">{t("allDoneText")}</p></div><Btn href="/sr/closing" testId="finish-day">{t("goGoods")}</Btn>{app?.state === "idle" && start("startAgain")}</>
        ) : !at ? (
          <>{place}{!demo && (app ? <><p className="ap-detail">{t("goStart", { market: startAt })}</p>{start("startWork")}</> : phoneApp ? <p className="ap-text">{t("nextStartWork", { market: startAt })}</p>
            : <><p className="ap-detail">{t("goStart", { market: startAt })}</p><Btn icon="go" onClick={checkIn} loading={busy} testId="check-in">{busy ? t("checkingIn") : reply ? t("retry") : t("startWork")}</Btn></>)}</>
        ) : goal?.shop ? (
          <>
            {place}
            {(orders > 0 || owed > 0) && (
              <div className="grid grid-cols-2 gap-3">
                {orders > 0 && <span className="flex items-center gap-3 text-ink"><Glyph name="truck" size={26} /><span><span className="ap-detail block">{t("jobsDeliver")}</span><b className="ap-name block">{digits(t("nOrders", { n: orders }), lang)}</b></span></span>}
                {owed > 0 && <span className="flex items-center gap-3 text-ink"><Glyph name="cash" size={26} /><span><span className="ap-detail block">{t("jobsCollect")}</span><b className="ap-name block">{money(owed, lang)}</b></span></span>}
              </div>
            )}
            <Btn icon="go" href={`/sr/shops/visit?shop=${goal.shop.id}`} testId="go-shop">{t("goShop")}</Btn>
          </>
        ) : stops.length > 0 && !next ? allDone : place}
        {app && (app.busy || app.state !== "idle" || !working) && app.text && <p className="ap-detail" role="status" data-testid="app-work">{digits(oneLang(app.text, lang), lang)}</p>}
        {working && app?.state === "idle" && start("startAgain")}
        {working && !demo && !phoneApp && <PingStatus />}
      </div>
    );
  };
  const end = working && (app ? app.state === "on" && <Btn kind="bad" onClick={() => appBridge()?.stopWork?.()} disabled={app.busy} testId="end-work">{t("endWork")}</Btn>
    : !phoneApp && next && <Btn kind="bad" href="/sr/closing" testId="end-work">{t("endWork")}</Btn>);

  if (!route.data?.market || !route.data.shops) return ( // no internet, or a market without a place on the map: the list works without the map
    <AppPage title={t("dailyWork")} sub={market} intro={`${date}${market ? `, ${market}` : ""}`}>{notes}{step(null)}{end}{list()}{carried}</AppPage>
  );
  const p = progress(route.data.shops);
  const top = (<div className="flex items-center gap-2">
    <Link href="/sr/me" className="ap-float min-w-0 flex-1 flex min-h-[56px] items-center gap-3 px-2 py-2 pr-4" data-testid="day-pill">
      <span className="ap-dot !h-10 !w-10 !rounded-full" data-tone="done">{initials(d?.name ?? "") || <Glyph name="me" size={20} />}</span>
      <span className="min-w-0 flex-1"><h1 className="ap-name truncate">{p.n ? digits(t("dayOf", { done: p.done, n: p.n }), lang) : t("dailyWork")}</h1><span className="ap-detail block truncate">{date}</span></span>
      <span className={outbox.length ? "text-watch-700" : "text-good-700"}><Glyph name={outbox.length ? "mobile" : "cloudOk"} /></span>
    </Link>
    <Link href="/sr/emergency" className="ap-round ap-float" aria-label={t("emReport")} data-testid="report-emergency"><span className="text-watch-700"><Glyph name="warn" /></span></Link>
  </div>);
  return <SrRouteMap d={{ ...route.data, demo }} working={working} reload={route.reload} onMoved={() => { today.reload(); plan.reload(); }} top={top} sheet={(goal, choose) => <div className="space-y-6">{notes}<div>{step(goal)}{end && <div className="pt-2">{end}</div>}</div>{list(goal?.shop?.id, choose)}{carried}</div>} />;
}
