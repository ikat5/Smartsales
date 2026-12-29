"use client";
import { useState } from "react";
import { toast } from "sonner";
import { MenuRow } from "@/components/app/MeParts";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Details, Empty, ErrorBox, Field, Loading, Page, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { matches, type Closing, type DealerToday } from "@/lib/dealerOps";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

function Accept({ id, onDone }: { id: number; onDone: () => void }) {
  const { t } = useLang();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function accept() {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/closings/${id}/accept`, { method: "POST", json: { note: note.trim() || null } });
      toast.success(t("clDone"));
      onDone();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 space-y-3">
      <p className="text-base text-ink-2">{t("clAcceptText")} {t("clEndsDay")}</p>
      <Field label={t("returnNote")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <Button size="lg" onClick={accept} loading={busy} testId="closing-accept">{t("clAccept")}</Button>
    </div>
  );
}

/** The exception: a day ends although nothing was handed in. The server keeps the reason. */
function EndDay({ onDone }: { onDone: () => void }) {
  const { t } = useLang();
  const men = useApi<DealerToday>("/trade/dealer/today").data?.salesmen.filter((m) => m.id && m.checked_in_at) ?? [];
  const [who, setWho] = useState(0), [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setProblem(null);
    try { await api(`/trade/dealer/salesmen/${who}/end-day`, { method: "POST", json: { day: dhakaToday(), reason: reason.trim() } }); toast.success(t("clEndDone")); setWho(0); setReason(""); onDone(); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  if (!men.length) return null;
  return (
    <Details summary={t("clEndTitle")}><div className="space-y-3" data-testid="end-day">
      <p className="text-ink-2">{t("clEndText")}</p>
      <Select label={t("reqSalesman")} value={who} onChange={setWho} testId="end-who" options={[{ value: 0, label: "–" }, ...men.map((m) => ({ value: m.id!, label: m.name }))]} />
      <Field label={t("reqReason")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="end-reason" /></Field>
      {problem && <ErrorBox error={problem} />}
      <Button size="lg" kind="danger" onClick={save} loading={busy} disabled={!who || reason.trim().length < 3} testId="end-go">{t("clEndGo")}</Button>
    </div></Details>
  );
}

export default function ClosingsPage() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<Closing[]>("/trade/dealer/closings");
  const n = (v: number) => digits(String(v), lang);
  return (
    <Page title={t("tdClosings")} back={{ href: "/dealer", label: t("today") }}>
      <MenuRow icon="box" label={t("moGoods")} href="/dealer/morning" testId="to-morning" />
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("tdClosings")} /> : !data.length ? <Empty title={t("clEmpty")}>{t("clEmptyText")}</Empty> : data.map((c) => (
        <Card key={c.id} title={c.salesman} aside={digits(stamp(c.submitted_at, lang), lang)}>
          <div className="space-y-1 text-base text-ink" data-testid="closing">
            <StatusPill status={matches(c) ? "good" : "problem"} label={t(matches(c) ? "clMatches" : "clDiffers")} />
            <p>{t("clCashLine", { counted: money(c.cash_counted, lang), book: money(c.cash_expected, lang) })}</p>
            {c.stock.map((l) => <p key={l.product_id} className={l.counted === l.expected ? "text-ink-2" : "font-semibold"}>{t("clGoodsLine", { product: l.name, counted: n(l.counted), book: n(l.expected) })}{l.amount != null && ` · ${money(l.amount, lang)}`}</p>)}
            {c.note && <p className="break-words">{c.note}</p>}
            {c.accepted_at && <p className="text-ink-2">{t("clDone")} {digits(stamp(c.accepted_at, lang), lang)}{c.dealer_note && ` · ${c.dealer_note}`}</p>}
          </div>
          {!c.accepted_at && <Accept id={c.id} onDone={reload} />}
        </Card>
      ))}
      <EndDay onDone={reload} />
    </Page>
  );
}
