"use client";
import { StatusPill } from "@/components/kit/status-pill";
import { PhotoRow } from "@/components/ShopPhotos";
import type { Return } from "@/lib/dealerOps";
import { reasonLabelKey } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";

/** One request to give goods back, with the dealer's answer. */
export function ReturnRow({ r, shop = false }: { r: Return; shop?: boolean }) {
  const { t, lang } = useLang();
  const key = reasonLabelKey(r.reason);
  const answer = [r.decision && t(`ret_${r.decision}`), r.credit != null && money(r.credit, lang), r.decision_note].filter(Boolean).join(" · ");
  return (
    <div className="space-y-1 text-base" data-testid="return-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words font-medium text-ink">{r.product} · {digits(t("qtyPieces", { n: r.qty }), lang)}{r.amount != null && ` · ${money(r.amount, lang)}`}</span>
        <StatusPill status={r.status === "requested" ? "watch" : r.status === "rejected" ? "problem" : "good"} label={t(`ret_${r.status}`)} />
      </div>
      <div className="break-words text-ink-2">{[shop && r.shop, digits(readableDay(r.day, dhakaToday(), lang) || r.day, lang), key ? t(key) : r.reason, r.note].filter(Boolean).join(" · ")}</div>
      <div className="break-words text-ink-2">{digits(t("rtNo", { no: r.id }), lang)}{r.price != null && ` · ${digits(t("perPiece", { price: money(r.price, lang) }), lang)}`}</div>
      {r.status === "requested" && <div className="break-words text-ink" data-testid="return-where">{r.handed_at ? t("rtHanded", { name: r.salesman ?? "" }) : r.collected_at ? t("rtWithSr", { name: r.salesman ?? "" }) : t("rtAtShop")}{r.paid && <span className="block">{t(`rtPaid_${r.paid}`)}</span>}</div>}
      {answer && <div className="break-words text-ink">{answer}</div>}
      {!!r.photos?.length && <PhotoRow base={shop ? "/trade/dealer/photos" : "/shops/me/proofs"} photos={r.photos} lang={lang} />}
    </div>
  );
}
