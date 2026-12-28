"use client";
import { useMemo } from "react";
import { AppPage } from "@/components/app/AppPage";
import { TerritoryMap } from "@/components/TerritoryMap";
import { Details, Empty, ErrorBox, Loading, Notice } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits } from "@/lib/order";
import type { MyTerritory } from "@/lib/territory";
import { useApi } from "@/lib/useApi";

/** The markets and shops the company gave this dealer, and what changes soon. Only to read. */
export default function DealerAreaPage() {
  const { t, lang } = useLang();
  const { data: d, error, reload } = useApi<MyTerritory>("/trade/dealer/territory");
  const see = useMemo(() => ({
    dealers: d?.dealer.lon != null && d.dealer.lat != null ? [{ lon: d.dealer.lon, lat: d.dealer.lat, name: t("arMe") }] : [],
    dots: (d?.markets ?? []).flatMap((m) => m.shops.flatMap((s) => (s.lon != null && s.lat != null ? [{ lon: s.lon, lat: s.lat, name: s.name, tone: "mine" as const }] : []))),
    areas: (d?.areas ?? []).flatMap((a) => (a.applied && a.boundary ? [a.boundary] : [])),
  }), [d, t]);
  const day = (x: string) => digits(readableDay(x, dhakaToday(), lang) || x, lang), soon = d?.areas.filter((a) => !a.applied) ?? [];
  return (
    <AppPage title={t("arTitle")} back="/dealer" intro={t("arText")} ready={!!d || !!error}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what={t("arTitle")} /> : <>
        {!d.dealer.active && <Notice kind="warn">{t("arClosed")}</Notice>}
        {see.dealers.length + see.dots.length > 0 && <TerritoryMap {...see} label={t("arTitle")} className="h-64" />}
        {soon.length > 0 && <ul data-testid="area-soon">{soon.map((a) => <li key={a.id} className="ap-text py-2">{a.name}: {t("arComes", { day: day(a.from_day) })}</li>)}</ul>}
        {!d.markets.length ? <Empty title={t("arNone")}>{t("arNoneText")}</Empty> : d.markets.map((m) => (
          <div key={m.id} data-testid="area-market"><Details summary={`${m.name}: ${digits(t("arShops", { n: m.shops.length }), lang)}`}>
            <div>
              <p className="ap-detail">{[m.upazila, m.district, m.since && t("arSince", { day: day(m.since) })].filter(Boolean).join(", ")}</p>
              <ul>{m.shops.map((s) => <li key={s.id} className="flex min-h-12 items-center justify-between gap-3 py-1"><span className="ap-text min-w-0 break-words">{s.name}</span>{s.phone && <a className="ap-link inline-flex min-h-12 items-center" href={`tel:${s.phone}`}>{t("call")}</a>}</li>)}</ul>
            </div>
          </Details></div>
        ))}
      </>}
    </AppPage>
  );
}
