"use client";
import { useState } from "react";
import { toast } from "sonner";
import { MessageRow } from "@/components/ShopMessages";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { parseAmount } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import type { Message } from "@/lib/trading";
import { useApi } from "@/lib/useApi";

const box = `${inputCls} !min-h-12 !text-base`;

function Answer({ m, onSaved }: { m: Message; onSaved: () => void }) {
  const { t } = useLang();
  const [answer, setAnswer] = useState("");
  const [credit, setCredit] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const paid = m.kind === "payment", needsCredit = m.entry_kind === "order";
  async function send(accept: boolean) {
    const amount = parseAmount(credit);
    if (!accept && answer.trim().length < 3) return setProblem(t("msgNeedAnswer"));
    if (accept && needsCredit && (typeof amount !== "number" || amount <= 0)) return setProblem(t("errInvalidAmount"));
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/messages/${m.id}/answer`, { method: "POST", json: { accept, answer: answer.trim() || null, credit: accept && needsCredit ? amount : null } });
      toast.success(t("msgSaved"));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 space-y-3" data-testid="answer">
      {needsCredit && <Field label={t("msgCredit")}><input className={`${box} tabular-nums`} inputMode="decimal" value={credit} data-testid="answer-credit" onChange={(e) => setCredit(e.target.value)} /></Field>}
      <Field label={t("msgAnswer")}><input className={box} maxLength={500} value={answer} data-testid="answer-text" onChange={(e) => setAnswer(e.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={() => send(true)} disabled={busy} testId="answer-yes">{t(paid ? "msgFound" : "msgRight")}</Button>
        <Button size="lg" kind="danger" onClick={() => send(false)} disabled={busy} testId="answer-no">{t(paid ? "msgNotFound" : "msgNotRight")}</Button>
      </div>
    </div>
  );
}

/** Shops report payments and wrong entries; the dealer's answer changes the account. */
export default function MessagesPage() {
  const { t } = useLang();
  const { data, error, reload } = useApi<Message[]>("/trade/dealer/messages");
  return (
    <Page title={t("msgTitle")} back={{ href: "/dealer", label: t("today") }}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("msgTitle")} /> : !data.length ? <Empty title={t("msgEmpty")}>{t("msgEmptyText")}</Empty>
        : data.map((m) => <Card key={m.id}><MessageRow m={m} shop />{m.status === "open" && <Answer m={m} onSaved={reload} />}</Card>)}
    </Page>
  );
}
