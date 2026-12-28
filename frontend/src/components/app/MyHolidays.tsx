"use client";
import { ErrorBox, Loading } from "@/components/ui";
import { longDay } from "@/lib/appLook";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import type { Coming } from "@/lib/territory";
import { useApi } from "@/lib/useApi";
import { Glyph } from "./Glyph";
import { PhotoRow } from "./patterns";

/** The company's holidays that count for this dealer or salesman. Only to read. */
export function MyHolidays() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<Coming[]>("/trade/holidays/mine");
  return (
    <section data-testid="my-holidays">
      <h2 className="ap-heading">{t("holTitle")}</h2>
      <p className="ap-text text-ink-2">{t("holText")}</p>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("holTitle")} /> : !data.length ? <p className="ap-text">{t("holNone")}</p>
        : <ul>{data.slice(0, 5).map((h) => <li key={h.day}><PhotoRow name={digits(longDay(h.day, lang), lang)} lead={<Glyph name="calendar" />} fact={h.markets ? `${h.name}. ${t("holOnly", { markets: h.markets.join(", ") })}` : h.name} /></li>)}</ul>}
    </section>
  );
}
