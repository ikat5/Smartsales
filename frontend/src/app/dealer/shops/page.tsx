"use client";
import { ShopRequests } from "@/components/ShopRequests";
import { Page } from "@/components/ui";
import { useLang } from "@/lib/i18n";

export default function DealerShopsPage() {
  const { t, lang } = useLang();
  return <Page title={t("shopRequests")}><ShopRequests lang={lang} /></Page>;
}
