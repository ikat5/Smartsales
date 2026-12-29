"use client";
import { useState } from "react";
import { toast } from "sonner";
import { ReturnRow } from "@/components/ReturnRow";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import type { Return } from "@/lib/dealerOps";
import { parseAmount } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { money } from "@/lib/order";
import { Tabs } from "@/components/app/Numbers";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";

function Decide({ r, onSaved }: { r: Return; onSaved: () => void }) {
  const { t, lang } = useLang();
  const spoiled = r.reason === "damaged" || r.reason === "expired_or_near_expiry";
  const [condition, setCondition] = useState<"good" | "damaged">(spoiled ? "damaged" : "good");
  const [decision, setDecision] = useState<"credit" | "replace" | "none">("credit");
  const [credit, setCredit] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const most = r.price == null ? null : r.price * r.qty;
  async function save(approve: boolean) {
    const amount = parseAmount(credit);
    if (!approve && note.trim().length < 3) return setProblem(t("retNeedNote"));
    if (approve && amount === "invalid") return setProblem(t("errInvalidAmount"));
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/returns/${r.id}/decide`, { method: "POST", json: { approve, condition, decision, credit: decision === "credit" ? amount : null, note: note.trim() || null } });
      toast.success(t("retSaved"));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3" data-testid="decide">
      <Select label={t("retCondition")} value={condition} onChange={setCondition} testId="ret-condition" options={[{ value: "good", label: t("retGood") }, { value: "damaged", label: t("retDamaged") }]} />
      <Select label={t("retWhat")} value={decision} onChange={setDecision} testId="ret-decision" options={(["credit", "replace", "none"] as const).map((d) => ({ value: d, label: t(`ret_${d}`) }))} />
      {decision === "credit" && <Field label={most == null ? t("amount") : t("retCredit", { amount: money(most, lang) })}><input className={`${inputCls} !min-h-12 !text-base tabular-nums`} inputMode="decimal" placeholder={most == null ? "" : String(most)} value={credit} onChange={(e) => setCredit(e.target.value)} /></Field>}
      <Field label={t("retNote")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={note} data-testid="ret-note" onChange={(e) => setNote(e.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={() => save(true)} disabled={busy} testId="ret-take">{t("retTake")}</Button>
        <Button size="lg" kind="danger" onClick={() => save(false)} disabled={busy} testId="ret-refuse">{t("retRefuse")}</Button>
      </div>
    </div>
  );
}

export default function ReturnsPage() {
  const { t } = useLang();
  const { data, error, reload } = useApi<Return[]>("/trade/dealer/returns");
  const [tab, setTab] = useState<"requested" | "approved" | "rejected">("requested");
  useRefresh(ORDERS_MS, reload);
  return (
    <Page title={t("returns")} back={{ href: "/dealer", label: t("today") }}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("returns")} /> : !data.length ? <Empty title={t("retEmpty")}>{t("retEmptyText")}</Empty> : (
        <>
          <Tabs label={t("returns")} value={tab} onChange={setTab} testId="return-tabs" options={(["requested", "approved", "rejected"] as const).map((v) => ({ value: v, label: t(({ requested: "rtOpen", approved: "rtTaken", rejected: "rtRefused" } as const)[v]), count: v === "requested" ? data.filter((r) => r.status === v).length : 0 }))} />
          {data.some((r) => r.status === tab) ? data.filter((r) => r.status === tab).map((r) => (
            <Card key={r.id}><ReturnRow r={r} shop />{r.status === "requested" && <div className="mt-3"><Decide r={r} onSaved={reload} /></div>}</Card>
          )) : <Empty title={t("rtNone")} />}
        </>
      )}
    </Page>
  );
}
