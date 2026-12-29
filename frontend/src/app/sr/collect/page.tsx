"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Facts } from "@/components/app/Numbers";
import { AppBar, Btn, Foot, Keypad, Segments } from "@/components/app/patterns";
import { Details, Empty, ErrorBox, Field, Loading, Page, Select, inputCls } from "@/components/ui";
import { pressKey } from "@/lib/appLook";
import { paymentProblem } from "@/lib/dayPlan";
import { PAY_METHODS, payKey, type PayMethod } from "@/lib/delivery";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money, type Plan } from "@/lib/order";
import { QUEUED, send } from "@/lib/outbox";
import { stopsOf } from "@/lib/srDay";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

type Slip = { receipt: { id: number; at: string; paid: number; method: PayMethod; reference: string | null }; owed: number; before: number };
const FAST = ["cash", "bkash", "nagad"] as const;

/** Take money from a shop, or note the day it will pay. */
function Collect() {
  const { t, lang } = useLang();
  const router = useRouter();
  const id = Number(useSearchParams().get("shop"));
  const plan = useApi<Plan>("/field/sr/routes");
  const s = stopsOf(plan.data).find((x) => x.id === id);
  const [typed, setTyped] = useState("");
  const [method, setMethod] = useState<PayMethod>("cash");
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const [ref, setRef] = useState("");
  const [slip, setSlip] = useState<Slip | null>(null);
  const [advance, setAdvance] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID()); // the same key again is the same payment, so a lost answer never books it twice
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setKey(crypto.randomUUID()); setProblem(null); };
  if (plan.error) return <LoadFailed error={plan.error} onRetry={plan.reload} />;
  if (!plan.data) return <Loading what={t("collectTitle")} />;
  const home = `/sr/shops/visit?shop=${id}`;
  if (!s) return <Page title={t("collectTitle")} back={{ href: "/sr/shops", label: t("backToShops") }}><Empty title={t("todayEmpty")} /></Page>;
  const owed = s.owed ?? 0, paid = Number(typed || 0), left = Math.max(owed, 0) - paid, name = s.name ?? s.owner_name ?? "", today = dhakaToday();

  async function save() {
    const wrong = paymentProblem({ paid, older: 0, day, advance }, owed);
    if (wrong) return setProblem(t(wrong, { amount: money(Math.max(owed, 0), lang) }));
    setBusy(true);
    setProblem(null);
    try {
      const r = await send<{ owed: number; receipt?: Slip["receipt"] }>(`/field/sr/shops/${id}/payment`, { paid, due_added: 0, promised_day: day || null, note: note.trim() || null, method, reference: ref.trim() || null, advance: left < 0 && advance, client_key: key }, { label: `${t("offPay")} ${money(paid, lang)}`, shop: id });
      toast.success(r === QUEUED ? t("offSaved") : t("paySaved", { amount: money(r.owed, lang) }));
      if (r !== QUEUED && r.receipt) return setSlip({ receipt: r.receipt, owed: r.owed, before: owed });
      router.push(home);
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  if (slip) return (
    <AppPage title={t("psTitle")} back={home}>
      <section className="ap-box" data-testid="receipt"><Facts rows={[[t("rcNo"), digits(String(slip.receipt.id), lang)], [t("rcShop"), name], [t("rcWhen"), digits(stamp(slip.receipt.at, lang), lang)], [t("payMethod"), t(payKey(slip.receipt.method))], [t("rcRef"), slip.receipt.reference],
        [t("payNote"), note.trim()], [t("rcBefore"), money(slip.before, lang)], [t("rcPaid"), money(slip.receipt.paid, lang)], [t("psLeft"), money(slip.owed, lang)]]} /></section>
      <Foot><Btn href={home} testId="receipt-done">{t("rcDone")}</Btn></Foot>
    </AppPage>
  );
  return (
    <div data-testid="pay-form">
      <div className="ap-head !px-0 !pt-0">
        <AppBar title={t("collectTitle")} back={home} />
        <div className="px-5 pb-6 pt-2 text-center">
          <p className="ap-text opacity-85">{owed > 0 ? t("owesNow", { shop: name, amount: money(owed, lang) }) : t("owesNothing", { shop: name })}</p>
          <p className="ap-figure-xl" data-testid="pay-paid" aria-live="polite">{money(paid, lang)}</p>
          <p className="ap-text opacity-85">{left < 0 ? t("overBy", { amount: money(-left, lang) }) : t("willBeLeft", { amount: money(left, lang) })}</p>
        </div>
      </div>
      <div className="ap-sheet"><div className="mx-auto max-w-[600px] space-y-3 pb-[calc(84px+env(safe-area-inset-bottom))]">
        <Segments label={t("payMethod")} testId="pay-method" value={(FAST as readonly string[]).includes(method) ? method as (typeof FAST)[number] : "" as never} onChange={change<PayMethod>(setMethod)} options={FAST.map((m) => ({ value: m, label: t(payKey(m)) }))} />
        <Keypad onKey={(k) => change(setTyped)(pressKey(typed, k))} />
        {left < 0 && <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-6 w-6 accent-ink" checked={advance} data-testid="pay-advance" onChange={(e) => change(setAdvance)(e.target.checked)} />{t("payAdvance", { amount: money(-left, lang) })}</label>}
        {problem && <ErrorBox error={problem} />}
        <Btn onClick={save} loading={busy} testId="pay-save">{!paid && day ? t("saveDay") : t("takeAmount", { amount: money(paid, lang) })}</Btn>
        {method !== "cash" && <Field label={t("rcRef")} hint={t("rcRefHint")}><input className={inputCls} maxLength={64} value={ref} onChange={(e) => change(setRef)(e.target.value)} data-testid="pay-ref" /></Field>}
        <Details summary={t("moreWays")}><div className="space-y-3">
          <Field label={t("payDay")} hint={digits(readableDay(day, today, lang), lang) || undefined}><input className={inputCls} type="date" min={today} value={day} onChange={(e) => change(setDay)(e.target.value)} data-testid="pay-day" /></Field>
          <Field label={t("payNote")}><input className={inputCls} maxLength={500} value={note} onChange={(e) => change(setNote)(e.target.value)} /></Field>
          <Select label={t("payMethod")} value={method} onChange={change<PayMethod>(setMethod)} testId="pay-other" options={PAY_METHODS.map((m) => ({ value: m, label: t(payKey(m)) }))} />
        </div></Details>
      </div></div>
    </div>
  );
}

export default function CollectPage() {
  return <Suspense fallback={<Loading />}><Collect /></Suspense>;
}
