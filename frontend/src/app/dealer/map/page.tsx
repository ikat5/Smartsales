"use client";
import { Empty, Page } from "@/components/ui";
import { useLang } from "@/lib/i18n";

export default function DealerMapPage() {
  const { t } = useLang();
  return (
    <Page title={t("map")} icon="info">
      <Empty title={t("mapEmpty")}>{t("mapEmptyText")}</Empty>
    </Page>
  );
}
