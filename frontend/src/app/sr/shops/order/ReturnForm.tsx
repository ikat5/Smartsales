"use client";
import { useState } from "react";
import { Button, ErrorBox, Field, Notice, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { RETURN_REASONS, digits, parseQty, returnProblem, type Product } from "@/lib/order";

/** SR return entry on the shop screen (FR-RTN-04, FR-RTN-05): product, pieces, reason from the list, free note. */
export function ReturnForm({ shopId, products }: { shopId: number; products: Product[] }) {
  const { t, lang } = useLang();
  const [f, setF] = useState({ product_id: 0, qty: 0, reason: "damaged", note: "" });
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const bad = returnProblem(f);
    if (bad) return setMsg({ error: true, text: t(bad) });
    setBusy(true);
    try {
      await api("/field/sr/returns", { method: "POST", json: { shop_id: shopId, ...f, note: f.note.trim() || null } });
      setMsg({ error: false, text: t("returnSaved") });
      setF({ ...f, product_id: 0, qty: 0, note: "" });
    } catch (e) {
      setMsg({ error: true, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="return-form">
      <Select label={t("returnProduct")} value={f.product_id} onChange={(v) => setF({ ...f, product_id: v })} testId="return-product"
        options={[{ value: 0, label: "–" }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
      <Field label={t("returnQty")}>
        <input className={inputCls} type="text" inputMode="numeric" value={f.qty ? digits(String(f.qty), lang) : ""} data-testid="return-qty" onChange={(e) => setF({ ...f, qty: parseQty(e.target.value) })} />
      </Field>
      <Select label={t("returnReason")} value={f.reason} onChange={(v) => setF({ ...f, reason: v })} testId="return-reason"
        options={RETURN_REASONS.map(([value, key]) => ({ value, label: t(key) }))} />
      <Field label={t("returnNote")}>
        <input className={inputCls} maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </Field>
      {msg && (msg.error ? <ErrorBox error={msg.text} /> : <Notice>{msg.text}</Notice>)}
      <Button size="lg" onClick={save} loading={busy} testId="return-save">{t("returnSave")}</Button>
    </div>
  );
}
