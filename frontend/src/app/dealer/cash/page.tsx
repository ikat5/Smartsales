"use client";
import { useSession } from "@/components/Shell";
import { Card, Empty, ErrorBox, Loading, Page, Table } from "@/components/ui";
import { taka, type CashBook } from "@/lib/cash";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

/** The dealer's own cash book, last 30 days. Who the dealer is comes from the token, not from this page. */
export default function DealerCashPage() {
  const { t } = useLang();
  const { me } = useSession();
  const { data, error } = useApi<CashBook>(me.dealer_id ? "/trade/cash" : null);
  return (
    <Page title={t("cashBook")} icon="box">
      {!me.dealer_id ? <ErrorBox error={t("dealerNotLinked")} /> : error ? <ErrorBox error={error} /> : !data ? <Loading what={t("loading")} /> : data.entries.length === 0 ? (
        <Empty title={t("cashEmpty")}>{t("cashEmptyText")}</Empty>
      ) : (
        <Card title={t("cashBook")} aside={`${t("cashIn")} ${taka(data.cash_in)} · ${t("cashOut")} ${taka(data.cash_out)}`}>
          <Table testId="dealer-cash" head={[t("cashDay"), t("cashIn"), t("cashOut"), t("cashNote")]}
            rows={data.entries.map((e) => [e.day, taka(e.cash_in), taka(e.cash_out), e.note ?? "–"])} />
        </Card>
      )}
    </Page>
  );
}
