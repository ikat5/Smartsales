"use client";
import { useRef, useState } from "react";
import { PhotoPicker } from "@/components/ShopPhotos";
import { Button, ErrorBox, Field, Notice, Select, inputCls } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { RETURN_REASONS, digits, parseQty, returnProblem, type Product } from "@/lib/order";
import { QUEUED, send } from "@/lib/outbox";
import { sendPhotos } from "@/lib/photo";

/** A request to give goods back; the dealer decides. With `shopId` a salesman asks for the shop, without it the shop itself.
 * (FR-RTN-04, FR-RTN-05): product, pieces, reason from the list, free note. */
export function ReturnForm({ shopId, products, onSaved }: { shopId?: number; products: Pick<Product, "id" | "name">[]; onSaved?: () => void }) {
  const { t, lang } = useLang();
  const [f, setF] = useState({ product_id: 0, qty: 0, reason: "damaged", note: "" });
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [mine, setMine] = useState(false); // the salesman has the goods in his hands already
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null); // the same request again after a lost answer is not a second one

  async function save() {
    const bad = returnProblem(f);
    if (bad) return setMsg({ error: true, text: t(bad) });
    setBusy(true);
    try {
      key.current ??= crypto.randomUUID();
      const root = shopId ? "/field/sr/returns" : "/shops/me/returns";
      const r = await send<{ id: number }>(root, { ...(shopId ? { shop_id: shopId, ...(mine ? { collected: true } : {}) } : {}), ...f, note: f.note.trim() || null, client_key: key.current }, { label: t("offReturn"), shop: shopId });
      key.current = null;
      const lost = photos.length > 0 && (r === QUEUED || !(await sendPhotos(`${root}/${r.id}/photos`, photos)));
      setMsg({ error: false, text: lost ? t("pfFailed") : t(r === QUEUED ? "offSaved" : "returnSaved") });
      setPhotos([]);
      setF({ ...f, product_id: 0, qty: 0, note: "" });
      onSaved?.();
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
      {shopId && <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-6 w-6 accent-ink" checked={mine} data-testid="return-mine" onChange={(e) => { key.current = null; setMine(e.target.checked); }} />{t("rtNowMine")}</label>}
      <PhotoPicker lang={lang} photos={photos} onChange={setPhotos} max={4} />
      {msg && (msg.error ? <ErrorBox error={msg.text} /> : <Notice>{msg.text}</Notice>)}
      <Button size="lg" onClick={save} loading={busy} testId="return-save">{t("returnSave")}</Button>
    </div>
  );
}
