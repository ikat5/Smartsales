"use client";
import { Empty, Page } from "@/components/ui";
import { useLang } from "@/lib/i18n";

export default function DealerPage() {
  const { t } = useLang();
  return (
    <Page title={t("orders")} icon="box">
      <Empty title={t("ordersEmpty")}>{t("ordersEmptyText")}</Empty>
    </Page>
  );
}
