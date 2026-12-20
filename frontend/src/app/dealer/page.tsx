"use client";
import { DealerInbox } from "@/components/DealerInbox";
import { useSession } from "@/components/Shell";
import { Card, ErrorBox, Loading, Page } from "@/components/ui";
import { areaOf, type Dealer } from "@/lib/dealers";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

export default function DealerPage() {
  const { t } = useLang();
  const { me } = useSession();
  const { data, error } = useApi<Dealer>(me.dealer_id ? `/trade/dealers/${me.dealer_id}` : null);
  return (
    <Page title={t("orders")} icon="box">
      {!me.dealer_id ? <ErrorBox error={t("dealerNotLinked")} /> : error ? <ErrorBox error={error} /> : !data ? <Loading what={t("loading")} /> : (
        <Card title={data.name} aside={data.code} className="print:hidden">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="dealer-profile">
            <dt className="text-slate-500">{t("area")}</dt><dd>{areaOf(data)}</dd>
            <dt className="text-slate-500">{t("phone")}</dt><dd>{data.phone ?? "–"}</dd>
            <dt className="text-slate-500">{t("address")}</dt><dd>{data.address ?? "–"}</dd>
          </dl>
        </Card>
      )}
      {me.dealer_id && <DealerInbox />}
    </Page>
  );
}
