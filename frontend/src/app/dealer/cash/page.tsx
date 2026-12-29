"use client";
import { useState } from "react";
import { useSession } from "@/components/Shell";
import { AppPage } from "@/components/app/AppPage";
import { MonthPick } from "@/components/app/DaysGraph";
import { Glyph, type GlyphName } from "@/components/app/Glyph";
import { MenuRow } from "@/components/app/MeParts";
import { Facts } from "@/components/app/Numbers";
import { PhotoRow } from "@/components/app/patterns";
import { Empty, ErrorBox, Loading, Notice } from "@/components/ui";
import { monthDays, pickEntries, type BookKind, type BookView, type DealerBook } from "@/lib/dealerDay";
import { PAY_METHODS, payKey, type PayMethod } from "@/lib/delivery";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const VIEWS: BookView[] = ["all", "shops", "men", "company", "sales"];
const ICON: Record<BookKind, GlyphName> = { payment: "hand", reversal: "undo", credit: "undo", older_due: "book", sale: "box", hand_over: "team", company_payment: "truck", company_reversal: "undo", company_note: "book" };

/** The dealer's money month by month. A payment counts when the shop pays; handing it in is a second line that adds nothing. */
export default function DealerCashPage() {
  const { t, lang } = useLang();
  const { me } = useSession();
  const today = dhakaToday();
  const [month, setMonth] = useState(today.slice(0, 7)), [view, setView] = useState<BookView>("all");
  const [from, to] = monthDays(month, today);
  const { data: d, error, reload } = useApi<DealerBook>(me.dealer_id ? `/trade/dealer/cash-book?date_from=${from}&date_to=${to}` : null);
  const n = (v: number) => money(v, lang), how = (m: string | null) => m && (m === "return" || m === "adjust" ? t(`pay_${m}`) : PAY_METHODS.includes(m as PayMethod) ? t(payKey(m as PayMethod)) : m);
  const rows = pickEntries(d?.entries ?? [], view);
  return (
    <AppPage title={t("cashBook")} back="/dealer" ready={!!d || !!error || !me.dealer_id}>
      {!me.dealer_id ? <ErrorBox error={t("dealerNotLinked")} /> : <>
        <MonthPick month={month} today={today} onChange={setMonth} />
        {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what={t("loading")} /> : <>
          <Facts testId="cash-totals" rows={[[t("cbIn"), n(d.totals.received)], [t("cbOut"), n(d.totals.to_company)], [t("cbLeft"), n(d.totals.balance)], [t("cbHanded"), n(d.totals.handed_over)], [t("cbCredits"), n(d.totals.credits)], [t("cbSales"), n(d.totals.sales)]]} />
          {Object.keys(d.methods).length > 0 && <p className="ap-detail">{Object.entries(d.methods).map(([m, v]) => `${how(m)} ${n(v)}`).join(" · ")}</p>}
          {d.with_salesmen.length > 0 && <section data-testid="cash-held"><h2 className="ap-heading">{t("cbHeldTitle")}</h2>{d.with_salesmen.map((m) => <p key={m.id} className="ap-text">{t("cbHeld", { name: m.name, amount: n(m.cash) })}</p>)}</section>}
          <p className="ap-detail">{t("cbOnce")}</p>
          <MenuRow icon="truck" label={t("cbCompany")} href="/dealer/company-account" />
          <div role="group" aria-label={t("saFilter")} className="ap-tabs !gap-2">{VIEWS.map((v) => <button key={v} type="button" className="ap-chip !border-0" aria-pressed={v === view} onClick={() => setView(v)} data-testid={`book-${v}`}>{t(`cbv_${v}`)}</button>)}</div>
          {d.more && <Notice>{t("cbMore")}</Notice>}
          {!rows.length ? <Empty title={t("cbEmpty")} /> : <ul data-testid="dealer-cash">{rows.map((e) => (
            <li key={e.id}><PhotoRow testId="cash-row" lead={<Glyph name={ICON[e.kind]} />} name={<>{t(`cb_${e.kind}`, { who: e.party ?? "" })}{e.reversed && <span className="ap-detail">, {t("reversed")}</span>}</>}
              fact={<>{digits([e.id, stamp(e.at, lang), how(e.method)].filter(Boolean).join(" · "), lang)}{e.reference && ` · ${e.reference}`}{(e.held_by || (e.salesman && e.kind !== "hand_over")) && <span className="block">{[e.kind !== "hand_over" && e.salesman, e.held_by && t(e.held_by === "salesman" ? "cbWithSr" : "cbWithMe")].filter(Boolean).join(", ")}</span>}{e.note && <span className="block break-words">{e.note}</span>}</>}
              right={<b className={`ap-name tabular-nums ${e.cash > 0 ? "text-good-700" : e.cash < 0 ? "text-problem-700" : ""}`}>{e.cash > 0 ? "+ " : e.cash < 0 ? "− " : ""}{n(Math.abs(e.amount))}</b>} /></li>))}</ul>}
        </>}
      </>}
    </AppPage>
  );
}
