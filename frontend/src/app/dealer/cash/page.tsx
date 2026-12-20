"use client";
import { useSession } from "@/components/Shell";
import { TagBadge } from "@/components/Tag";
import { StatusPill } from "@/components/kit/status-pill";
import { Card, Empty, ErrorBox, Loading, Page, Table } from "@/components/ui";
import { cashLegs, taka, type CashBook } from "@/lib/cash";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { useApi } from "@/lib/useApi";

/** Sign, amount and word together, so in and out differ without colour: "+ ৳1,200.50 In" in green, "− ৳20.00 Out" in red. */
function Money({ e, inline = false }: { e: { cash_in?: number | null; cash_out?: number | null }; inline?: boolean }) {
  const { lang } = useLang();
  return (
    <span className={inline ? "flex flex-wrap items-center gap-x-5 gap-y-2" : "flex flex-col items-start gap-1"}>
      {cashLegs(e, lang).map((l) => (
        <span key={l.kind} className={`flex flex-wrap items-center gap-2 text-base font-semibold tabular-nums ${l.status === "good" ? "text-good-700" : "text-problem-700"}`} data-kind={l.kind}>
          {l.sign} ৳{taka(l.amount)}
          <StatusPill status={l.status} label={l.word} />
        </span>
      ))}
    </span>
  );
}

/** The dealer's own cash book, last 30 days. Who the dealer is comes from the token, not from this page. */
export default function DealerCashPage() {
  const { t, lang } = useLang();
  const { me } = useSession();
  const { data, error, reload } = useApi<CashBook>(me.dealer_id ? "/trade/cash" : null);
  const today = dhakaToday();
  return (
    <Page title={t("cashBook")} icon="database">
      {!me.dealer_id ? <ErrorBox error={t("dealerNotLinked")} /> : error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("loading")} /> : data.entries.length === 0 ? (
        <Empty title={t("cashEmpty")}>{t("cashEmptyText")}</Empty>
      ) : (
        <Card title={t("cashBook")} aside={data.entries[0]?.source_tag ? <TagBadge tag={data.entries[0].source_tag} /> : undefined}>
          <div className="mb-4 rounded-xl border border-line bg-slate-50/70 p-3" data-testid="cash-totals"><Money e={data} inline /></div>
          <Table testId="dealer-cash" head={[t("cashDay"), t("amount"), t("cashNote")]} align={["left", "left", "left"]}
            rows={data.entries.map((e) => [
              <span key={`d-${e.id}`} className="text-base text-slate-900">{readableDay(e.day, today, lang) || e.day}</span>,
              <Money key={e.id} e={e} />,
              <span key={`n-${e.id}`} className="text-base text-slate-700">{e.note ?? "–"}</span>,
            ])} />
        </Card>
      )}
    </Page>
  );
}
