"use client";
import { Reorder, useDragControls } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Reasons } from "@/components/Reasons";
import { StopsMap } from "@/components/StopsMap";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { MenuRow } from "@/components/app/MeParts";
import { AnswerNeeded, Btn, Foot, MovedTag, PhotoRow, Switch } from "@/components/app/patterns";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Details, Empty, ErrorBox, Field, Loading, Notice, Page, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { ShopFacts } from "@/components/app/ShopNumbers";
import { clock12, longDay } from "@/lib/appLook";
import { isShared, moveStop, movedShops, questions, removedPayload } from "@/lib/dealerApp";
import type { ShopNumbers } from "@/lib/dealerDay";
import { allShops, flip, give, pickFree, restOf, uncovered, works, setMarket, takeOff, toDraft, toPlanPayload, weekday, type DayPlan, type Draft, type FreeView, type PlanMarket, type PlanShop } from "@/lib/dayPlan";
import { useLang } from "@/lib/i18n";
import { dhakaToday, isDay, readableDay } from "@/lib/inbox";
import { digits } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const SHOWN = 30; // free shops on the page at once; the search finds the others
const SAY = { suggested: "planSuggested", auto: "planAuto", confirmed: "planConfirmed" } as const;
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
type Say = (key: Parameters<ReturnType<typeof useLang>["t"]>[0], v?: Record<string, string | number>) => string;

function MarketDays({ m, onSaved }: { m: PlanMarket; onSaved: () => void }) {
  const { t, lang } = useLang();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save(kind: "closed_days" | "haat_days", n: number) {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/markets/${m.id}/days`, { method: "PUT", json: { closed_days: m.closed_days, haat_days: m.haat_days, [kind]: flip(m[kind], n) } });
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 py-3">
      <div className="ap-name">{m.name}</div>
      {(["closed_days", "haat_days"] as const).map((kind) => (
        <div key={kind} role="group" aria-label={`${m.name}: ${t(kind === "closed_days" ? "closedOn" : "haatOn")}`} className="flex flex-wrap items-center gap-1.5">
          <span className="w-14 text-ink-2">{t(kind === "closed_days" ? "closedOn" : "haatOn")}</span>
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <button key={n} type="button" aria-pressed={m[kind].includes(n)} disabled={busy} onClick={() => save(kind, n)}
              className="min-h-12 min-w-12 rounded-full border border-hairline px-2 text-ink-2 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:font-semibold aria-pressed:text-surface">{weekday(n, lang)}</button>
          ))}
        </div>
      ))}
      {problem && <ErrorBox error={problem} />}
    </div>
  );
}

/** One stop: drag it by the handle, or tap it for the other ways. */
function StopRow({ s, n, locked, onOpen }: { s: PlanShop; n: number; locked: boolean; onOpen: () => void }) {
  const { t, lang } = useLang();
  const drag = useDragControls();
  return (
    <Reorder.Item as="li" value={s.id} dragListener={false} dragControls={drag} className="flex items-center gap-1" data-testid="plan-shop">
      <button type="button" className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-2 text-left" onClick={onOpen} disabled={locked} data-testid={`stop-${s.id}`}>
        <span className="ap-dot" data-tone={s.visited ? "done" : s.moved_from ? "moved" : undefined}>{digits(String(n), lang)}</span>
        <span className="min-w-0 flex-1"><span className="ap-name block break-words">{s.name}</span><Reasons reasons={s.reasons} owed={s.owed} promised={s.promised_day} lang={lang} /></span>
      </button>
      {s.visited ? <StatusPill status="good" label={t("planVisited")} /> : !locked && <button type="button" className="ap-round ap-drag" aria-label={t("dragStop", { shop: s.name })} onPointerDown={(e) => drag.start(e)}><Glyph name="drag" /></button>}
    </Reorder.Item>
  );
}

/** Who works on this day. A salesman on leave cannot get a route. */
function Workers({ plan, draft, onChange, onLeave, busy }: { plan: DayPlan; draft: Draft; onChange: (d: Draft) => void; onLeave: (m: DayPlan["salesmen"][number]) => void; busy: boolean }) {
  const { t, lang } = useLang();
  return (
    <Details summary={t("nrWho")}><ul data-testid="workers">{plan.salesmen.map((m) => (
      <li key={m.id}><PhotoRow name={m.name} lead={<Glyph name="me" />} fact={m.leave ? `${t("nrLeave")}: ${m.leave}` : draft[m.id] ? digits(t("nrShops", { n: draft[m.id].shops.length }), lang) : t("planOff")}
        right={m.leave ? <StatusPill status="watch" label={t("nrLeave")} /> : <span className="flex items-center gap-2">{!m.checked_in && <button type="button" className="ap-link" disabled={busy} onClick={() => onLeave(m)} data-testid={`leave-${m.id}`}>{t("nrMarkLeave")}</button>}<Switch on={!!draft[m.id]} disabled={m.checked_in} label={m.name} onChange={(on) => onChange(works(plan, draft, m.id, on))} /></span>} /></li>))}</ul></Details>
  );
}

function Editor({ plan, early, reload }: { plan: DayPlan; early: string | null; reload: () => void }) {
  const { t, lang } = useLang();
  const say: Say = (k, v) => digits(t(k, v), lang);
  const today = dhakaToday();
  const [edited, setEdited] = useState<Draft | null>(null);
  const [man, setMan] = useState(plan.salesmen[0].id);
  const [why, setWhy] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<number | null>(null); // the shop whose ways are open
  const [ask, setAsk] = useState<number | null>(null); // the moved shop that needs a reason
  const [reason, setReason] = useState("");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const draft = edited ?? toDraft(plan), shops = allShops(plan), asks = questions(plan.asks ?? []);
  const numbers = useApi<ShopNumbers[]>("/trade/dealer/shop-accounts").data, facts = new Map(numbers?.map((s) => [s.id, s])); // an extra: the plan works without it
  const [market, setMk] = useState(0), [view, setView] = useState<FreeView>("all"), [check, setCheck] = useState(false);
  const rest = restOf(plan, draft), free = pickFree(rest, find, market, view, plan.day, facts), bare = uncovered(plan, draft);
  const time = plan.auto_at && new Date(plan.auto_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });
  const m = plan.salesmen.find((x) => x.id === man) ?? plan.salesmen[0], mine = draft[m.id], list = (mine?.shops ?? []).map((id) => shops.get(id)).filter((s) => !!s);
  const moved = movedShops(plan, m.id), q = asks.find((a) => (a.to_salesman_id ?? a.salesman_id) === m.id) ?? asks[0], chosen = open === null ? null : shops.get(open);

  const title = plan.day === today ? `${m.name}: ${t("todayRoute")}` : t("nextRouteOf", { name: m.name });

  async function run(act: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setProblem(null);
    try {
      await act();
      if (done) toast.success(done);
      reload();
      return true;
    } catch (e) {
      setProblem((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const save = () => run(async () => {
    const removed = removedPayload(plan, draft, why);
    await api("/trade/dealer/day-plan", { method: "PUT", json: { ...toPlanPayload(plan.day, draft), ...(early ? { early_reason: early } : {}), ...(removed.length ? { removed } : {}) } });
    setEdited(null);
    setWhy({});
  }, t(plan.status === "suggested" ? "routeSent" : "planSaved"));
  const leave = (x: DayPlan["salesmen"][number]) => void run(async () => { await api("/trade/dealer/days-off", { method: "POST", json: { day: plan.day, salesman_id: x.id, name: null } }); setEdited(null); }, t("nrLeaveDone", { name: x.name }));
  /** A moved shop leaves the route only with a reason; any other shop goes at once. */
  function remove(s: PlanShop) {
    setOpen(null);
    if (s.moved_from && !why[s.id]) { setReason(""); setAsk(s.id); } else setEdited(takeOff(draft, m.id, s.id));
  }
  const answer = (json: object) => run(() => api(`/trade/dealer/missed/${q!.id}/answer`, { method: "POST", json }), t("saved"));
  const day = (d: string) => digits(readableDay(d, today, lang) || d, lang);
  const others = plan.salesmen.filter((x) => x.id !== m.id);

  return (
    <>
      <div data-testid="plan-status"><Notice kind={edited || plan.status === "suggested" ? "warn" : plan.status === "confirmed" ? "success" : "info"}>{edited ? t("planChanged") : plan.status === "suggested" && !time ? t("planOpen") : say(SAY[plan.status], { time: time ?? "" })}</Notice></div>
      <Workers plan={plan} draft={draft} onChange={setEdited} onLeave={leave} busy={busy} />
      {edited && plan.status === "suggested" && <Btn kind="soft" icon="route" onClick={() => setEdited(null)} testId="plan-auto">{t("nrAuto")}</Btn>}
      {bare.length > 0 && <Notice kind="warn"><span data-testid="uncovered">{say("nrCheck", { n: bare.length })}</span></Notice>}
      {plan.salesmen.length > 1 && <div role="tablist" aria-label={t("tdMen")} className="ap-tabs">{plan.salesmen.map((x) => <button key={x.id} type="button" role="tab" aria-selected={x.id === m.id} onClick={() => setMan(x.id)} data-testid={`man-${x.id}`}>{x.name}</button>)}</div>}
      <div data-testid={`plan-of-${m.id}`} className="space-y-6">
        {list.length > 0 && <div className="-mx-5"><StopsMap stops={list} label={title} /></div>}
        <div><h2 className="ap-title break-words">{title}</h2><p className="ap-detail" data-testid="plan-count">{digits(longDay(plan.day, lang), lang)}, {mine ? say("planShops", { n: mine.shops.length }) : t("planOff")}{m.checked_in && `, ${t("planStarted")}`}</p></div>
        {q && (
          <AnswerNeeded busy={busy} name={isShared(q) ? q.salesman : q.shop} path={shops.get(q.shop_id)?.picture}
            problem={isShared(q) ? say(q.problem === "many" ? "askMany" : "askNoWork", { n: q.n, day: day(q.from_day) }) : say(`ask_${q.problem as "far"}`, { n: q.missed_days })}
            first={isShared(q) ? { label: t("askShare"), onClick: () => void run(async () => { const r = await api<{ shared: number }>("/trade/dealer/missed/share", { method: "POST", json: { salesman_id: q.salesman_id, from_day: q.from_day } }); toast.success(say("askShared", { n: r.shared })); }) }
              : q.other ? { label: t("askGive", { name: q.other.name }), onClick: () => void answer({ salesman_id: q.other!.id }) } : { label: day(q.later ?? addDays(today, 1)), onClick: () => void answer({ day: q.later ?? addDays(today, 1) }) }}
            second={!isShared(q) && q.other && q.later ? { label: day(q.later), onClick: () => void answer({ day: q.later }) } : undefined} />
        )}
        {asks.length > 1 && <p className="ap-detail">{say("askMore", { n: asks.length - 1 })}</p>}
        {moved.length > 0 && (
          <section><h3 className="ap-heading">{t("missedBefore")}</h3><ul>
            {moved.map((s) => {
              const on = Object.values(draft).some((x) => x.shops.includes(s.id));
              return <li key={s.id} className={on ? "" : "ap-off"}><PhotoRow testId="moved-shop" name={s.name} photo={{ name: s.name, path: s.picture }} fact={[on ? s.added_min != null && say("addsMin", { n: Math.round(s.added_min) }) : why[s.id], (s.missed_days ?? 0) > 1 && say("missedDays", { n: s.missed_days! })].filter(Boolean).join(", ") || t("missedOnce")}
                right={<Switch on={on} disabled={s.visited} label={s.name} onChange={(go) => (go ? setEdited(give(draft, m.id, s)) : remove(s))} />} /></li>;
            })}
          </ul></section>
        )}
        {mine && <section><h3 className="ap-heading">{t("allStops")}</h3>
          <Reorder.Group as="ol" axis="y" values={mine.shops} onReorder={(ids: number[]) => setEdited({ ...draft, [m.id]: { ...mine, shops: ids } })}>
            {list.map((s, i) => <StopRow key={s.id} s={s} n={i + 1} locked={s.visited} onOpen={() => setOpen(s.id)} />)}
          </Reorder.Group></section>}
      </div>
      <Details summary={say("planRest", { n: rest.length })}>
        <p className="mb-3 text-ink-2">{t("planRestText")}</p>
        <Field label={t("planFind")}><input type="search" className={inputCls} value={find} onChange={(e) => setFind(e.target.value)} data-testid="plan-find" /></Field>
        <div role="group" aria-label={t("saFilter")} className="ap-tabs !gap-2 my-2">{(["all", "goods", "owes", "day"] as const).map((v) => <button key={v} type="button" className="ap-chip !border-0" aria-pressed={v === view} onClick={() => setView(v)} data-testid={`free-${v}`}>{t(`nrf_${v}`)}</button>)}</div>
        {plan.markets.length > 1 && <Select label={t("nrMarket")} value={market} onChange={setMk} testId="free-market" options={[{ value: 0, label: t("nrf_all") }, ...plan.markets.map((k) => ({ value: k.id, label: k.name }))]} />}
        <ul className="mt-2" data-testid="plan-rest">
          {free.slice(0, SHOWN).map((s) => <li key={s.id}><PhotoRow name={<button type="button" className="text-left" onClick={() => setOpen(s.id)} data-testid={`about-${s.id}`}>{s.name}</button>} photo={{ name: s.name, path: s.picture }} fact={<>{s.market}<Reasons reasons={s.reasons} owed={s.owed} promised={s.promised_day} lang={lang} /></>}
            right={<button type="button" className="ap-add" aria-label={`${t("planAdd", { shop: s.name })} ${m.name}`} onClick={() => setEdited(give(draft, m.id, s))} data-testid={`add-${s.id}`}><Glyph name="plus" /></button>} /></li>)}
        </ul>
        {free.length > SHOWN && <p className="mt-2 text-ink-2">{say("planMore", { n: free.length - SHOWN })}</p>}
      </Details>
      <Details summary={t("planMarket", { name: m.name })}>
        <Select label={t("planMarket", { name: m.name })} value={mine?.market_id ?? 0} disabled={m.checked_in} testId={`market-of-${m.id}`} onChange={(id) => setEdited(setMarket(plan, draft, m.id, id))}
          options={[{ value: 0, label: t("planOff") }, ...plan.markets.filter((k) => k.ready || k.id === mine?.market_id).map((k) => ({ value: k.id, label: k.name }))]} />
        {plan.markets.filter((k) => !k.ready).map((k) => <div key={k.id} className="mt-3"><Notice kind="warn">{t("planNoStart", { market: k.name })}</Notice></div>)}
      </Details>
      <Details summary={t("marketDays")}>
        <p className="mb-2 text-ink-2">{t("marketDaysText")}</p>
        {plan.markets.map((k) => <MarketDays key={k.id} m={k} onSaved={reload} />)}
      </Details>
      <MenuRow icon="calendar" label={t("rsTitle")} href="/dealer/settings" />
      <Foot>{problem && <div className="mb-2"><ErrorBox error={problem} /></div>}<Btn onClick={() => (bare.length ? setCheck(true) : void save())} loading={busy} disabled={plan.status === "confirmed" && !edited} testId="plan-save">{t(plan.status === "suggested" ? "assignRoute" : "saveRoute")}</Btn></Foot>

      <Drawer open={!!chosen} onOpenChange={(o) => { if (!o) setOpen(null); }} showSwipeHandle>
        <DrawerContent lang={lang}><DrawerHeader><DrawerTitle className="ap-heading">{chosen?.name}</DrawerTitle></DrawerHeader>
          {chosen && !Object.values(draft).some((x) => x.shops.includes(chosen.id)) && <div className="overflow-y-auto px-5 pb-6">
            {plan.salesmen.filter((o) => !o.leave).map((o) => <button key={o.id} type="button" className="ap-row" data-testid={`assign-${o.id}`} onClick={() => { setEdited(give(draft, o.id, chosen)); setOpen(null); }}><Glyph name="team" />{t("nrGiveTo", { name: o.name })}</button>)}
            <About id={chosen.id} s={facts.get(chosen.id)} />
          </div>}
          {chosen && mine?.shops.includes(chosen.id) && <div className="overflow-y-auto px-5 pb-6">
            <MovedTag days={chosen.missed_days ?? 0} />
            {([["up", -1], ["down", 1]] as const).map(([icon, by]) => { const at = mine.shops.indexOf(chosen.id), to = at + by; return <button key={icon} type="button" className="ap-row disabled:opacity-40" disabled={to < 0 || to >= mine.shops.length} onClick={() => setEdited(moveStop(draft, m.id, at, to))} data-testid={`move-${icon}`}><Glyph name={icon} />{t(by < 0 ? "stopUp" : "stopDown")}</button>; })}
            {others.map((o) => <button key={o.id} type="button" className="ap-row" data-testid={`give-${o.id}`} onClick={() => { setEdited(give(takeOff(draft, m.id, chosen.id), o.id, chosen)); setOpen(null); }}><Glyph name="team" />{t("askGive", { name: o.name })}</button>)}
            <button type="button" className="ap-row text-problem-700" onClick={() => remove(chosen)} data-testid={`off-${chosen.id}`}><Glyph name="wrong" />{t("planRemove")}</button>
            <About id={chosen.id} s={facts.get(chosen.id)} />
          </div>}
        </DrawerContent>
      </Drawer>
      <Drawer open={check} onOpenChange={setCheck} showSwipeHandle>
        <DrawerContent lang={lang}><DrawerHeader><DrawerTitle className="ap-heading">{say("nrCheck", { n: bare.length })}</DrawerTitle></DrawerHeader>
          <div className="min-h-0 space-y-3 overflow-y-auto px-5 pb-6" data-testid="coverage">
            <p className="text-ink-2">{t("nrCheckText")}</p>
            <ul>{bare.slice(0, SHOWN).map((s) => <li key={s.id}><PhotoRow name={s.name} photo={{ name: s.name, path: s.picture }} fact={<>{s.market}<Reasons reasons={s.reasons} owed={s.owed} promised={s.promised_day} lang={lang} /></>} right={<button type="button" className="ap-link" onClick={() => { setCheck(false); setOpen(s.id); }}>{t("reqOpen")}</button>} /></li>)}</ul>
            <Btn onClick={() => setCheck(false)}>{t("nrBack")}</Btn>
            <Btn kind="plain" onClick={() => { setCheck(false); void save(); }} testId="publish-anyway">{t("nrPublish")}</Btn>
          </div>
        </DrawerContent>
      </Drawer>
      <Drawer open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }} showSwipeHandle>
        <DrawerContent lang={lang}><DrawerHeader><DrawerTitle className="ap-heading">{t("offWhy", { shop: ask === null ? "" : shops.get(ask)?.name ?? "" })}</DrawerTitle></DrawerHeader>
          <div className="space-y-3 px-5 pb-6"><label className="ap-note block"><span className="ap-detail block">{t("writeWhat")}</span><textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="off-reason" /></label>
            <Btn disabled={reason.trim().length < 3} testId="off-ok" onClick={() => { setWhy({ ...why, [ask!]: reason.trim() }); setEdited(Object.fromEntries(Object.entries(draft).map(([k, x]) => [k, { ...x, shops: x.shops.filter((i) => i !== ask) }]))); setAsk(null); }}>{t("planRemove")}</Btn></div>
        </DrawerContent>
      </Drawer>
    </>
  );
}

/** What the dealer should know before giving this shop to somebody. */
function About({ id, s }: { id: number; s: ShopNumbers | undefined }) {
  const { t } = useLang();
  return <div className="mt-4 space-y-3"><h3 className="ap-heading">{t("nrFacts")}</h3>{s && <ShopFacts s={s} />}<MenuRow icon="book" label={t("nrHistory")} href={`/dealer/account?shop=${id}`} /></div>;
}

/** Before the evening hour the next day is closed. A dealer who cannot wait writes why; the server keeps it. */
function Early({ opens, onGo }: { opens: string; onGo: (why: string) => void }) {
  const { t, lang } = useLang();
  const [why, setWhy] = useState("");
  return (
    <section className="ap-need space-y-3" data-testid="not-open">
      <h2 className="ap-heading">{digits(t("nrClosed", { time: clock12(opens) }), lang)}</h2><p className="ap-text">{t("nrClosedText")}</p>
      <Details summary={t("nrEarly")}><div className="space-y-3"><Field label={t("nrEarlyWhy")}><input className={inputCls} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} data-testid="early-why" /></Field><Btn kind="soft" disabled={why.trim().length < 3} onClick={() => onGo(why.trim())} testId="early-go">{t("nrEarly")}</Btn></div></Details>
    </section>
  );
}

/** A salesman stops in the middle of the day: another one takes the shops that nobody visited. */
function HandOver({ plan, onMoved }: { plan: DayPlan; onMoved: () => void }) {
  const { t, lang } = useLang();
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const men = (not: number) => [{ value: 0, label: "–" }, ...plan.salesmen.filter((m) => m.id !== not).map((m) => ({ value: m.id, label: m.name }))];
  async function move() {
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<{ moved: number }>("/trade/dealer/day-plan/hand-over", { method: "POST", json: { from_salesman: from, to_salesman: to } });
      toast.success(digits(t("hoDone", { n: r.moved }), lang));
      onMoved();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Details summary={t("hoTitle")}>
      <div className="space-y-3" data-testid="hand-over">
        <p className="text-ink-2">{t("hoText")}</p>
        <Select label={t("hoFrom")} value={from} onChange={setFrom} options={men(to)} testId="ho-from" />
        <Select label={t("hoTo")} value={to} onChange={setTo} options={men(from)} testId="ho-to" />
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" kind="secondary" onClick={move} loading={busy} disabled={!from || !to} testId="ho-go">{t("hoGo")}</Button>
      </div>
    </Details>
  );
}

/** The dealer decides each day which salesman visits which shops. The server suggests; the dealer changes and saves. */
export default function DealerPlanPage() {
  const { t, lang } = useLang();
  const today = dhakaToday();
  const [day, setDay] = useState(today), [early, setEarly] = useState<Record<string, string>>({});
  const now = useApi<DayPlan>(`/trade/dealer/day-plan?day=${today}`).data, tomorrow = addDays(today, 1);
  const { data, error, reload } = useApi<DayPlan>(`/trade/dealer/day-plan?day=${day}`);
  if (data && data.day === day && !data.salesmen.length) return <Page title={t("dayPlan")}><Empty title={t("planNoMen")}>{t("planNoMenText")}</Empty></Page>;
  return (
    <AppPage title={t("assignRoute")} back="/dealer" ready={!!data || !!error}
      action={<label className="relative mr-3 flex min-h-12 items-center gap-2 font-semibold"><Glyph name="calendar" size={20} />{digits((readableDay(day, today, lang) || day).split(", ").at(-1)!, lang)}<input type="date" aria-label={t("planDay")} className="absolute inset-0 opacity-0" min={today} max={addDays(today, 7)} value={day} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* an old browser opens it by itself */ } }} onChange={(e) => isDay(e.target.value) && setDay(e.target.value)} data-testid="plan-day" /></label>}>
      <div className="ap-row2" role="group" aria-label={t("planDay")} data-testid="plan-days">{[today, tomorrow].map((d) => <button key={d} type="button" className="ap-box text-left" aria-current={d === day} onClick={() => setDay(d)} data-testid={d === today ? "box-today" : "box-next"}><b className="ap-name block">{t(d === today ? "nrToday" : "nrNext")}</b><span className="ap-detail block">{d === today && now ? digits(t("nrTodayText", { done: now.status === "suggested" ? 0 : now.salesmen.filter((m) => m.shops.length).length, all: now.salesmen.length }), lang) : digits(readableDay(d, today, lang) ?? d, lang)}</span></button>)}</div>
      {day === today && <MenuRow icon="map" label={t("nrMap")} href="/dealer/live" />}
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data || data.day !== day ? <Loading what={t("loading")} />
        : data.open === false && data.opens_at && !early[day] ? <Early opens={data.opens_at} onGo={(why) => setEarly({ ...early, [day]: why })} />
        : <>{day === today && data.status !== "suggested" && data.salesmen.length > 1 && <HandOver plan={data} onMoved={reload} />}<Editor key={day} plan={data} early={data.open === false ? early[day] ?? null : null} reload={reload} /></>}
    </AppPage>
  );
}
