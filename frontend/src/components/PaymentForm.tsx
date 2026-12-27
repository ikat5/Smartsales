"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button, ErrorBox, Field, Select, inputCls } from "@/components/ui";
import { paymentProblem } from "@/lib/dayPlan";
import { PAY_METHODS, parseAmount, payKey, type PayMethod } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { QUEUED, send } from "@/lib/outbox";

const EMPTY = { paid: "", older: "", day: "", note: "" };

/** Money a shop paid, or the day it will pay. `older` adds a due from the dealer's own book; `open` shows the form at once. */
export function PaymentForm({ path, owed, phone, older = false, open: startOpen = false, onSaved }: { path: string; owed: number; phone?: string | null; older?: boolean; open?: boolean; onSaved: () => void }) {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(startOpen);
  const [method, setMethod] = useState<PayMethod>("cash");
  const [advance, setAdvance] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [key, setKey] = useState(() => crypto.randomUUID()); // the same key again is the same payment, so a lost answer never books it twice
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [k]: e.target.value }); setKey(crypto.randomUUID()); };
  const today = dhakaToday(), box = `${inputCls} !min-h-12 !text-base tabular-nums`;

  const typed = parseAmount(f.paid), typedOlder = parseAmount(f.older);
  const over = typeof typed === "number" ? typed - Math.max(owed, 0) - (typeof typedOlder === "number" ? typedOlder : 0) : 0;

  async function save() {
    const paid = parseAmount(f.paid), more = parseAmount(f.older);
    if (paid === "invalid" || more === "invalid") return setProblem(t("errInvalidAmount"));
    const wrong = paymentProblem({ paid: paid ?? 0, older: more ?? 0, day: f.day, advance }, owed);
    if (wrong) return setProblem(t(wrong, { amount: money(Math.max(owed, 0), lang) }));
    setBusy(true);
    setProblem(null);
    try {
      const r = await send<{ owed: number }>(path, { paid: paid ?? 0, due_added: more ?? 0, promised_day: f.day || null, note: f.note.trim() || null, method, advance: over > 0 && advance, client_key: key }, { label: `${t("offPay")} ${money(paid ?? 0, lang)}`, shop: Number(path.match(/shops\/(\d+)/)?.[1]) });
      toast.success(r === QUEUED ? t("offSaved") : t("paySaved", { amount: money(r.owed, lang) }));
      setF(EMPTY);
      setAdvance(false);
      setKey(crypto.randomUUID());
      setOpen(startOpen);
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button size="lg" kind="secondary" onClick={() => setOpen(true)} testId="pay-open">{t("payOpen")}</Button>
        {phone && <a href={`tel:${phone}`} className="inline-flex min-h-12 items-center rounded-full px-4 text-base font-medium text-ink underline">{t("call")}</a>}
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-hairline bg-subtle p-3" data-testid="pay-form">
      <div className="grid gap-3 sm:grid-cols-2">
        {older && <Field label={t("payOlder")}><input className={box} inputMode="decimal" value={f.older} onChange={set("older")} data-testid="pay-older" /></Field>}
        <Field label={t("payPaid")}><input className={box} inputMode="decimal" value={f.paid} onChange={set("paid")} data-testid="pay-paid" /></Field>
        <Select label={t("payMethod")} value={method} onChange={(m) => { setMethod(m); setKey(crypto.randomUUID()); }} testId="pay-method" options={PAY_METHODS.map((m) => ({ value: m, label: t(payKey(m)) }))} />
        <Field label={t("payDay")} hint={digits(readableDay(f.day, today, lang), lang) || undefined}><input className={box} type="date" min={today} value={f.day} onChange={set("day")} data-testid="pay-day" /></Field>
        <Field label={t("payNote")}><input className={box} maxLength={500} value={f.note} onChange={set("note")} /></Field>
      </div>
      {over > 0 && (
        <label className="flex min-h-12 items-center gap-3 text-base text-ink">
          <input type="checkbox" className="h-6 w-6 accent-ink" checked={advance} data-testid="pay-advance" onChange={(e) => { setAdvance(e.target.checked); setKey(crypto.randomUUID()); }} />
          {t("payAdvance", { amount: money(over, lang) })}
        </label>
      )}
      {problem && <ErrorBox error={problem} />}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={save} loading={busy} testId="pay-save">{t("paySave")}</Button>
        {!startOpen && <Button size="lg" kind="secondary" onClick={() => setOpen(false)} disabled={busy}>{t("cancelForm")}</Button>}
      </div>
    </div>
  );
}
