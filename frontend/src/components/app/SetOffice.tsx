"use client";
import { Btn } from "./patterns";
import { useLang } from "@/lib/i18n";

/** Shown until the dealer's office is on the map: without it the salesmen cannot start work there. */
export function SetOffice() {
  const { t } = useLang();
  return <section className="ap-need space-y-3" data-testid="set-office"><p className="ap-text text-ink">{t("officeNeed")}</p><Btn icon="map" href="/dealer/office">{t("officeSet")}</Btn></section>;
}
