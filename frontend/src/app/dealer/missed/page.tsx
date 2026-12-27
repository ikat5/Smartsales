"use client";
import { useState } from "react";
import { MissedRows, PeriodPick, type Period } from "@/components/MissedTable";
import { AppPage } from "@/components/app/AppPage";
import { Empty, ErrorBox, Loading } from "@/components/ui";
import type { MissedReport } from "@/lib/dealerApp";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

export default function DealerMissedPage() {
  const { t } = useLang();
  const [period, setPeriod] = useState<Period>("week");
  const { data, error, reload } = useApi<MissedReport>(`/trade/dealer/missed/report?period=${period}`);
  return (
    <AppPage title={t("mrTitle")} back="/dealer" ready={!!data || !!error}>
      <PeriodPick value={period} onChange={setPeriod} />
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("mrTitle")} /> : !data.salesmen.length ? <Empty title={t("mrNone")}>{t("mrNoneText")}</Empty> : <MissedRows d={data} />}
    </AppPage>
  );
}
