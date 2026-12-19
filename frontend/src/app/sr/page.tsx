"use client";
import { Empty, Page } from "@/components/ui";
import { useLang } from "@/lib/i18n";

export default function SrPage() {
  const { t } = useLang();
  return (
    <Page title={t("today")} icon="route">
      <Empty title={t("todayEmpty")}>{t("todayEmptyText")}</Empty>
    </Page>
  );
}
