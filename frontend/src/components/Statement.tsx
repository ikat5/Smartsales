"use client";
import { useState } from "react";
import { toast } from "sonner";
import { WrongEntry } from "@/components/ShopMessages";
import { Button, Card, ErrorBox, Field, Notice, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { canReverse, change, type Account, type Entry } from "@/lib/dealerOps";
import { payKey, type PayMethod } from "@/lib/delivery";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";

function Reverse({ e, onSaved }: { e: Entry; onSaved: () => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/ledger/${e.id}/reverse`, { method: "POST", json: { note: note.trim() } });
      toast.success(t("reverseDone"));
      onSaved();
    } catch (x) {
      setProblem((x as Error).message);
      setBusy(false);
    }
  }
  if (!open) return <Button size="lg" kind="secondary" onClick={() => setOpen(true)} testId="reverse">{t("reverse")}</Button>;
  return (
    <div className="space-y-2">
      <Field label={t("reverseWhy")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={note} data-testid="reverse-note" onChange={(x) => setNote(x.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <div className="flex gap-2">
        <Button size="lg" onClick={save} loading={busy} disabled={note.trim().length < 3} testId="reverse-save">{t("reverse")}</Button>
        <Button size="lg" kind="secondary" onClick={() => setOpen(false)} disabled={busy}>{t("cancelForm")}</Button>
      </div>
    </div>
  );
}

/** What a shop owes and every entry behind it, newest first. `onChanged` lets the dealer take a wrong entry back, `onWrong` lets the shop say that it is wrong. */
export function Statement({ data, onChanged, onWrong }: { data: Account; onChanged?: () => void; onWrong?: () => void }) {
  const { t, lang } = useLang();
  const today = dhakaToday();
  const day = (d: string) => digits(readableDay(d, today, lang) || d, lang);
  return (
    <>
      <Card title={t(data.owed < 0 ? "accAdvance" : "accOwes")}>
        <div className="text-2xl font-semibold tabular-nums text-ink" data-testid="owed">{money(Math.abs(data.owed), lang)}</div>
        {data.promised_day && <p className="mt-1 text-base text-ink-2">{t("paysOn", { day: day(data.promised_day) })}</p>}
      </Card>
      {data.unknown > 0 && <Notice kind="warn">{digits(t("accUnknown", { n: data.unknown }), lang)}</Notice>}
      <Card title={t("accEntries")}>
        {!data.entries.length ? <p className="text-base text-ink-2">{t("accEmpty")}</p> : (
          <ul className="divide-y divide-hairline">
            {data.entries.map((e) => (
              <li key={`${e.kind}-${e.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-base" data-testid="entry">
                <div className="min-w-0 flex-1">
                  <div className="break-words font-medium text-ink">{t(`ac_${e.kind}` as Key, { no: e.order_no ?? "" })}{e.reversed && <span className="font-normal text-ink-2"> · {t("reversed")}</span>}</div>
                  <div className="break-words text-ink-2">{[day(e.day), e.method && t(e.method === "return" ? "pay_return" : e.method === "adjust" ? "pay_adjust" : payKey(e.method as PayMethod)), e.salesman, e.note].filter(Boolean).join(" · ")}</div>
                  {e.kind === "delivery" && <div className="text-ink-2">{e.credit == null ? t("accNotWritten") : e.credit > 0 ? t("accPaidThen", { amount: money(e.credit, lang) }) : null}</div>}
                  {e.open != null && <div className="text-ink-2" data-testid="entry-open">{e.open > 0 ? t("accOpen", { amount: money(e.open, lang) }) : t("accPaid")}</div>}
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-semibold text-ink">{change(e) < 0 ? "−" : "+"}{money(Math.abs(change(e)), lang)}</div>
                  <div className="text-ink-2">{t("accBalance", { amount: money(e.balance, lang) })}</div>
                </div>
                {onChanged && canReverse(e) && <div className="basis-full"><Reverse e={e} onSaved={onChanged} /></div>}
                {onWrong && !e.reversed && e.kind !== "reversal" && <div className="basis-full"><WrongEntry e={e} onSaved={onWrong} /></div>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
