"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Details, ErrorBox, Field, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import type { Entry } from "@/lib/dealerOps";
import { PAY_METHODS, parseAmount, payKey, type PayMethod } from "@/lib/delivery";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { paidProblem, type Message } from "@/lib/trading";

const box = `${inputCls} !min-h-12 !text-base`;

/** One message with its answer; the same for the shop and the dealer. */
export function MessageRow({ m, shop = false }: { m: Message; shop?: boolean }) {
  const { t, lang } = useLang();
  const about = m.kind === "dispute" && [m.order_no && t("ac_delivery", { no: m.order_no }), !m.order_no && money(m.entry_paid || m.entry_due || 0, lang)];
  return (
    <div className="space-y-1 text-base" data-testid="message">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words font-medium text-ink">{shop && `${m.shop} · `}{t(`msg_${m.kind}`, { amount: money(m.amount ?? 0, lang) })}</span>
        <StatusPill status={m.status === "open" ? "watch" : m.status === "accepted" ? "good" : "problem"} label={t(`msg_${m.status}`)} />
      </div>
      <div className="break-words text-ink-2">{[digits(stamp(m.at), lang), m.method && t(payKey(m.method)), m.reference, ...(about || []), m.note].filter(Boolean).join(" · ")}</div>
      {m.answer && <div className="break-words text-ink">{m.answer}</div>}
    </div>
  );
}

/** The shop says that it paid. Only the dealer's answer changes the due. */
export function PaidForm({ onSaved }: { onSaved: () => void }) {
  const { t } = useLang();
  const [f, setF] = useState({ amount: "", method: "bkash" as PayMethod, reference: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const set = (p: Partial<typeof f>) => { key.current = null; setF({ ...f, ...p }); };
  async function send() {
    const wrong = paidProblem(f);
    if (wrong) return setProblem(t(wrong));
    setBusy(true);
    setProblem(null);
    key.current ??= crypto.randomUUID();
    try {
      await api("/shops/me/payments", { method: "POST", json: { amount: parseAmount(f.amount), method: f.method, reference: f.reference.trim() || null, note: f.note.trim() || null, client_key: key.current } });
      set({ amount: "", reference: "", note: "" });
      toast.success(t("msgSent"));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Details summary={t("msgPay")}>
      <div className="space-y-3" data-testid="paid-form">
        <p className="text-base text-ink-2">{t("msgPayHelp")}</p>
        <Field label={t("payPaid")}><input className={`${box} tabular-nums`} inputMode="decimal" value={f.amount} data-testid="paid-amount" onChange={(e) => set({ amount: e.target.value })} /></Field>
        <Select label={t("payMethod")} value={f.method} onChange={(method) => set({ method })} testId="paid-method" options={PAY_METHODS.map((m) => ({ value: m, label: t(payKey(m)) }))} />
        {f.method !== "cash" && <Field label={t("msgRef")}><input className={box} maxLength={64} autoCapitalize="characters" value={f.reference} data-testid="paid-ref" onChange={(e) => set({ reference: e.target.value })} /></Field>}
        <Field label={t("payNote")}><input className={box} maxLength={500} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" onClick={send} loading={busy} testId="paid-send">{t("msgSend")}</Button>
      </div>
    </Details>
  );
}

/** "This is wrong" below an entry of the shop's account. */
export function WrongEntry({ e, onSaved }: { e: Entry; onSaved: () => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function send() {
    setBusy(true);
    setProblem(null);
    try {
      await api("/shops/me/disputes", { method: "POST", json: { entry_kind: e.kind === "delivery" ? "order" : "ledger", entry_id: e.id, note: note.trim() } });
      toast.success(t("msgSent"));
      setOpen(false);
      setNote("");
      onSaved();
    } catch (x) {
      setProblem((x as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!open) return <Button size="lg" kind="secondary" onClick={() => setOpen(true)} testId="wrong">{t("msgWrong")}</Button>;
  return (
    <div className="space-y-2">
      <Field label={t("msgWhat")}><input className={box} maxLength={500} value={note} data-testid="wrong-note" onChange={(x) => setNote(x.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={send} loading={busy} disabled={note.trim().length < 3} testId="wrong-send">{t("msgSend")}</Button>
        <Button size="lg" kind="secondary" onClick={() => setOpen(false)} disabled={busy}>{t("cancelForm")}</Button>
      </div>
    </div>
  );
}

export function MyMessages({ list }: { list: Message[] }) {
  const { t } = useLang();
  if (!list.length) return null;
  return <Card title={t("msgMine")}><ul className="divide-y divide-hairline">{list.map((m) => <li key={m.id} className="py-3"><MessageRow m={m} /></li>)}</ul></Card>;
}
