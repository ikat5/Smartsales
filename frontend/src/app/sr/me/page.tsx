"use client";
import { SyncState } from "@/components/Outbox";
import { AppPage } from "@/components/app/AppPage";
import { MenuRow, Settings } from "@/components/app/MeParts";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import { DayState, type SrToday } from "../DayState";
import { Problem } from "../Problem";

/** The salesman's own page: his day, what waits on the phone, and the settings. */
export default function SrMePage() {
  const { t } = useLang();
  const { data: d } = useApi<SrToday>("/field/sr/today"); // the settings below work without it
  return (
    <AppPage title={d?.name ?? t("tabMe")} intro={d?.market ? t("todayMarket", { market: d.market }) : undefined}>
      {d?.market && <DayState d={d} />}
      <SyncState />
      <section>
        <h2 className="ap-heading">{t("meDay")}</h2>
        <MenuRow icon="check" label={t("finishDay")} href="/sr/day-end" />
        <MenuRow icon="wallet" label={t("moTitle")} href="/sr/month" />
        <MenuRow icon="shop" label={t("meNewShops")} href="/sr/verify" />
        <div className="mt-3"><Problem /></div>
      </section>
      <Settings role="sr" />
    </AppPage>
  );
}
