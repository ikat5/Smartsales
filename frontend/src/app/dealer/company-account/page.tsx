"use client";
import { useSession } from "@/components/Shell";
import { AppPage } from "@/components/app/AppPage";
import { CompanyOrders } from "@/components/app/DealerBoard";
import { Facts } from "@/components/app/Numbers";
import { FigureHead, PhotoRow } from "@/components/app/patterns";
import { Glyph } from "@/components/app/Glyph";
import { Details, Empty, ErrorBox, Loading } from "@/components/ui";
import { AGES, type DealerAccount } from "@/lib/dealerAccount";
import type { CompanyOrder } from "@/lib/dealerApp";
import { goodsSums } from "@/lib/supplyBoard";
import { PAY_METHODS, payKey, type PayMethod } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

/** Pieces of the orders to the company, from the order to the count at the dealer. */
function Goods() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<CompanyOrder[]>("/trade/dealer/company-orders");
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data?.length) return null;
  const n = goodsSums(data), row = (x: { qty: number; amount: number }) => `${digits(t("qtyPieces", { n: x.qty }), lang)} · ${money(x.amount, lang)}`;
  return <section className="space-y-3" data-testid="company-goods"><h2 className="ap-heading">{t("caGoods")}</h2><Facts rows={[[t("caAsked"), row(n.asked)], [t("caOk"), row(n.approved)], [t("caSent"), row(n.sent)], [t("caGot"), row(n.got)], [t("caComing"), row(n.coming)]]} />
    <Details summary={t("saOrderList")}><CompanyOrders orders={data} /></Details></section>;
}

/** What this dealer owes the company, how old it is, and every entry behind it. The company writes; the dealer reads. */
export default function CompanyAccountPage() {
  const { t, lang } = useLang();
  const { me } = useSession();
  const { data: a, error, reload } = useApi<DealerAccount>(me.dealer_id ? `/trade/dealers/${me.dealer_id}/account` : null);
  const n = (v: number) => money(v, lang), c = a?.credit;
  return (
    <AppPage title={t("caTitle")} back="/dealer" ready={!!a || !!error}>
      {!me.dealer_id ? <ErrorBox error={t("dealerNotLinked")} /> : error ? <ErrorBox error={error} onRetry={reload} /> : !a || !c ? <Loading what={t("caTitle")} /> : <>
        <div className="-mx-5"><FigureHead label={t(a.balance < 0 ? "caAdvance" : "caOwe")} value={n(Math.abs(a.balance))}
          note={c.limit == null ? undefined : (c.room ?? 0) < 0 ? t("caOver", { amount: n(-(c.room ?? 0)), limit: n(c.limit) }) : t("caLimit", { limit: n(c.limit), room: n(c.room ?? 0) })} /></div>
        {(c.requested > 0 || c.approved > 0) && <p className="ap-text">{t("caOpenOrders", { asked: n(c.requested), approved: n(c.approved) })}</p>}
        {AGES.some((k) => a.ages[k] > 0) && <section><h2 className="ap-heading">{t("caAge")}</h2><dl data-testid="ages">{AGES.map((k) => <div key={k} className="flex min-h-10 items-center justify-between gap-3"><dt className="ap-text">{t(`caa_${k}`)}</dt><dd className="ap-name tabular-nums">{n(a.ages[k])}</dd></div>)}</dl></section>}
        <Goods />
        {!a.entries.length ? <Empty title={t("caNone")}>{t("caNoneText")}</Empty> : <ul data-testid="account-entries">{a.entries.map((e, i) => (
          <li key={`${e.kind}-${e.id ?? e.day}-${i}`}><PhotoRow name={t(`cak_${e.kind}`, { no: e.invoice ?? "" })} lead={<Glyph name={e.kind === "delivery" ? "truck" : e.kind === "reversal" ? "undo" : "cash"} />}
            fact={<>{digits([readableDay(e.day, dhakaToday(), lang) || e.day, PAY_METHODS.includes(e.method as PayMethod) && t(payKey(e.method as PayMethod))].filter(Boolean).join(" · "), lang)}{e.reference && ` · ${e.reference}`}{e.allocations.length > 0 && <span className="block">{t("caPaidTo", { list: e.allocations.map((x) => `${digits(readableDay(x.day, dhakaToday(), lang) || x.day, lang)} ${n(Number(x.amount))}`).join(", ") })}</span>}{e.id && <span className="block">{digits(t("caNo", { no: e.id }), lang)}</span>}{e.note && <span className="block break-words">{e.note}</span>}{e.open != null && <span className="block">{e.open > 0 ? t("caLeft", { amount: n(e.open) }) : t("caPaid")}</span>}</>}
            right={<b className="ap-name tabular-nums">{e.credit > 0 || e.debit < 0 ? "−" : ""}{n(Math.abs(e.debit - e.credit))}</b>} /></li>))}</ul>}
      </>}
    </AppPage>
  );
}
