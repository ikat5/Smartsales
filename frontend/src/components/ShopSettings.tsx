"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Details, ErrorBox, Field, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { parseAmount } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";

type State = "open" | "temporary" | "permanent";
type Shop = { id: number; owner_name?: string | null; phone: string | null; credit_limit?: number | null; closed?: "temporary" | "permanent" | null };

/** The dealer corrects the owner's name and number, sets how much the shop may owe, or marks it as closed. */
export function ShopSettings({ shop, onSaved }: { shop: Shop; onSaved: () => void }) {
  const { t } = useLang();
  const [f, setF] = useState({ owner_name: shop.owner_name ?? "", phone: shop.phone ?? "", limit: shop.credit_limit == null ? "" : String(shop.credit_limit), state: (shop.closed ?? "open") as State });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const box = `${inputCls} !min-h-12 !text-base`;
  async function save() {
    const limit = parseAmount(f.limit);
    if (limit === "invalid") return setProblem(t("errInvalidAmount"));
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/shops/${shop.id}/settings`, { method: "PUT", json: { owner_name: f.owner_name.trim() || null, phone: f.phone.trim() || null, credit_limit: limit, closed: f.state === "open" ? null : f.state } });
      toast.success(t("shSaved"));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Details summary={t("shData")}>
      <div className="space-y-3" data-testid="shop-settings">
        <Field label={t("fOwner")}><input className={box} maxLength={200} value={f.owner_name} onChange={(e) => setF({ ...f, owner_name: e.target.value })} /></Field>
        <Field label={t("fMobile")}><input className={box} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label={t("shLimit")}><input className={`${box} tabular-nums`} inputMode="decimal" value={f.limit} data-testid="shop-limit" onChange={(e) => setF({ ...f, limit: e.target.value })} /></Field>
        <Select label={t("shState")} value={f.state} onChange={(state) => setF({ ...f, state })} testId="shop-state" options={(["open", "temporary", "permanent"] as const).map((s) => ({ value: s, label: t(`sh_${s}`) }))} />
        {f.state !== "open" && <p className="text-base text-ink-2">{t("shClosedHelp")}</p>}
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" onClick={save} loading={busy} testId="shop-settings-save">{t("saveIt")}</Button>
      </div>
    </Details>
  );
}
