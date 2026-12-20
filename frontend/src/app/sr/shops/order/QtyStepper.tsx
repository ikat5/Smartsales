"use client";
import { Icon } from "@/components/Icon";
import { inputCls } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { digits, parseQty, stepQty } from "@/lib/order";

const BTN = "grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-slate-300 bg-white text-slate-900 transition-[transform,background-color] duration-[120ms] ease-(--ease-out) hover:bg-slate-50 active:scale-[0.97] active:bg-slate-100 disabled:opacity-40";

/** − and + buttons of 48 px around a field the SR can also type in (Bengali digits too). */
export function QtyStepper({ product, qty, onChange }: { product: string; qty: number; onChange: (qty: number) => void }) {
  const { t, lang } = useLang();
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={BTN} disabled={qty === 0} aria-label={t("qtyLess", { product })} data-testid="qty-less" onClick={() => onChange(stepQty(qty, -1))}>
        <Icon name="minus" />
      </button>
      <input className={`${inputCls} !w-20 text-center tabular-nums`} type="text" inputMode="numeric" autoComplete="off" placeholder={digits("0", lang)} aria-label={`${product}: ${t("pieces")}`}
        value={qty ? digits(String(qty), lang) : ""} data-testid="qty" onChange={(e) => onChange(parseQty(e.target.value))} />
      <button type="button" className={BTN} aria-label={t("qtyMore", { product })} data-testid="qty-more" onClick={() => onChange(stepQty(qty, 1))}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
