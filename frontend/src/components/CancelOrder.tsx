"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button, ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import type { ShopOrder } from "@/lib/shop";

/** The shop takes its order back while the dealer has not answered; asks once more first. */
export function CancelOrder({ o, onDone }: { o: ShopOrder; onDone: () => void }) {
  const { t } = useLang();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function cancel() {
    setBusy(true);
    try {
      await api(`/shops/me/orders/${o.id}/cancel`, { method: "POST" });
      toast.success(t("cancelDone", { no: o.order_no }));
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
    onDone();
  }
  if (problem) return <ErrorBox error={problem} />;
  if (!ask) return <Button size="lg" kind="secondary" onClick={() => setAsk(true)} testId="cancel-order">{t("cancelOrder")}</Button>;
  return (
    <div className="flex flex-wrap items-center gap-2"><span className="basis-full text-ink">{t("cancelAsk")}</span>
      <Button size="lg" kind="danger" onClick={cancel} loading={busy} testId="cancel-yes">{t("cancelYes")}</Button>
      <Button size="lg" kind="secondary" onClick={() => setAsk(false)} disabled={busy}>{t("keepOrder")}</Button></div>
  );
}
