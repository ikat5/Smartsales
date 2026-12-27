"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Reasons } from "@/components/Reasons";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Details, Empty, ErrorBox, Field, Loading, Notice, Page, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { allShops, flip, give, restOf, setMarket, takeOff, toDraft, toPlanPayload, weekday, type DayPlan, type Draft, type PlanMarket, type PlanShop } from "@/lib/dayPlan";
import { useLang } from "@/lib/i18n";
import { dhakaToday, isDay, readableDay } from "@/lib/inbox";
import { digits } from "@/lib/order";
import { useApi } from "@/lib/useApi";
import { BottomBar } from "../BottomBar";

const SHOWN = 30; // free shops on the page at once; the search finds the others
const SAY = { suggested: "planSuggested", auto: "planAuto", confirmed: "planConfirmed" } as const;
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);

function ShopLine({ s, children }: { s: PlanShop; children: React.ReactNode }) {
  const { lang } = useLang();
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3" data-testid="plan-shop">
      <div className="min-w-0 flex-1 basis-44 space-y-1">
        <div className="break-words text-base font-medium text-ink">{s.name}<span className="font-normal text-ink-2"> · {s.market}</span></div>
        <Reasons reasons={s.reasons} owed={s.owed} promised={s.promised_day} lang={lang} />
      </div>
      {children}
    </li>
  );
}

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
    <div className="space-y-2 border-t border-hairline py-3">
      <div className="text-base font-medium text-ink">{m.name}</div>
      {(["closed_days", "haat_days"] as const).map((kind) => (
        <div key={kind} role="group" aria-label={`${m.name}: ${t(kind === "closed_days" ? "closedOn" : "haatOn")}`} className="flex flex-wrap items-center gap-1.5">
          <span className="w-14 text-base text-ink-2">{t(kind === "closed_days" ? "closedOn" : "haatOn")}</span>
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

function Editor({ plan, reload }: { plan: DayPlan; reload: () => void }) {
  const { t, lang } = useLang();
  const [edited, setEdited] = useState<Draft | null>(null);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const draft = edited ?? toDraft(plan);
  const shops = allShops(plan);
  const free = restOf(plan, draft).filter((s) => `${s.name} ${s.market}`.toLowerCase().includes(find.trim().toLowerCase()));
  const time = new Date(plan.auto_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api("/trade/dealer/day-plan", { method: "PUT", json: toPlanPayload(plan.day, draft) });
      toast.success(t("planSaved"));
      setEdited(null);
      reload();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div data-testid="plan-status"><Notice kind={edited ? "warn" : plan.status === "confirmed" ? "success" : "info"}>{edited ? t("planChanged") : digits(t(SAY[plan.status], { time }), lang)}</Notice></div>
      {plan.markets.filter((m) => !m.ready).map((m) => <Notice key={m.id} kind="warn">{t("planNoStart", { market: m.name })}</Notice>)}
      {plan.salesmen.map((m) => {
        const mine = draft[m.id];
        return (
          <Card key={m.id} title={m.name} aside={m.checked_in ? <StatusPill status="good" label={t("planStarted")} /> : undefined}>
            <div data-testid={`plan-of-${m.id}`}>
              <Select label={t("planMarket", { name: m.name })} value={mine?.market_id ?? 0} disabled={m.checked_in} testId={`market-of-${m.id}`}
                onChange={(id) => setEdited(setMarket(plan, draft, m.id, id))}
                options={[{ value: 0, label: t("planOff") }, ...plan.markets.filter((k) => k.ready || k.id === mine?.market_id).map((k) => ({ value: k.id, label: k.name }))]} />
              {mine && <p className="mt-3 text-base font-medium text-ink">{digits(t("planShops", { n: mine.shops.length }), lang)}</p>}
              <ul className="divide-y divide-hairline">
                {mine?.shops.map((id) => shops.get(id)).filter((s) => !!s).map((s) => (
                  <ShopLine key={s.id} s={s}>
                    {s.visited ? <StatusPill status="good" label={t("planVisited")} /> : <Button size="lg" kind="secondary" onClick={() => setEdited(takeOff(draft, m.id, s.id))} testId={`off-${s.id}`}>{t("planRemove")}</Button>}
                  </ShopLine>
                ))}
              </ul>
            </div>
          </Card>
        );
      })}
      <Card title={digits(t("planRest", { n: restOf(plan, draft).length }), lang)}>
        <p className="mb-3 text-base text-ink-2">{t("planRestText")}</p>
        <Field label={t("planFind")}><input type="search" className={`${inputCls} !min-h-12 !text-base`} value={find} onChange={(e) => setFind(e.target.value)} data-testid="plan-find" /></Field>
        <ul className="mt-2 divide-y divide-hairline" data-testid="plan-rest">
          {free.slice(0, SHOWN).map((s) => (
            <ShopLine key={s.id} s={s}>
              <select aria-label={t("planAdd", { shop: s.name })} className={`${inputCls} !min-h-12 !w-40 !text-base`} value="" data-testid={`add-${s.id}`} onChange={(e) => setEdited(give(draft, Number(e.target.value), s))}>
                <option value="" disabled>{t("planAddPick")}</option>
                {plan.salesmen.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </ShopLine>
          ))}
        </ul>
        {free.length > SHOWN && <p className="mt-2 text-base text-ink-2">{digits(t("planMore", { n: free.length - SHOWN }), lang)}</p>}
      </Card>
      <Details summary={t("marketDays")}>
        <p className="mb-2 text-base text-ink-2">{t("marketDaysText")}</p>
        {plan.markets.map((m) => <MarketDays key={m.id} m={m} onSaved={reload} />)}
      </Details>
      <BottomBar>
        <div className="min-w-0 flex-1">{problem && <ErrorBox error={problem} />}</div>
        <Button size="lg" onClick={save} loading={busy} disabled={plan.status === "confirmed" && !edited} testId="plan-save">{t("planSave")}</Button>
      </BottomBar>
    </>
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
        <p className="text-base text-ink-2">{t("hoText")}</p>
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
  const [day, setDay] = useState(() => addDays(today, 1));
  const { data, error, reload } = useApi<DayPlan>(`/trade/dealer/day-plan?day=${day}`);
  return (
    <Page title={t("dayPlan")} icon="users">
      <Field label={t("planDay")} hint={digits(readableDay(day, today, lang), lang)}>
        <input type="date" className={`${inputCls} !min-h-12 !text-base`} min={today} max={addDays(today, 7)} value={day} onChange={(e) => isDay(e.target.value) && setDay(e.target.value)} data-testid="plan-day" />
      </Field>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data || data.day !== day ? <Loading what={t("loading")} />
        : !data.salesmen.length ? <Empty title={t("planNoMen")}>{t("planNoMenText")}</Empty> : <>{day === today && data.salesmen.length > 1 && <HandOver plan={data} onMoved={reload} />}<Editor key={day} plan={data} reload={reload} /></>}
    </Page>
  );
}
