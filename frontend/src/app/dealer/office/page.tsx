"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Btn, Foot } from "@/components/app/patterns";
import { PlacePicker } from "@/components/ShopForm";
import { ErrorBox, Loading } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import type { Live } from "@/lib/live";
import type { Spot } from "@/lib/shop";
import { useApi } from "@/lib/useApi";

/** The dealer puts the own office on the map. The salesmen start their work there. */
export default function OfficePage() {
  const { t, lang } = useLang();
  const router = useRouter();
  const { data, error, reload } = useApi<Live>("/trade/dealer/live");
  const [picked, setPicked] = useState<Spot | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api("/trade/dealer/office", { method: "PUT", json: { lon: picked!.lon, lat: picked!.lat } });
      toast.success(t("officeSaved"));
      router.push("/dealer");
    } catch (e) { setProblem((e as Error).message); setBusy(false); }
  }
  const old = data?.office;
  return (
    <AppPage title={t("officeTitle")} intro={t("officeNeed")} ready={!!data || !!error}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("officeTitle")} /> : <>
        <PlacePicker lang={lang} spot={picked ?? (old ? { lon: old.lon, lat: old.lat, accuracy_m: null, location_source: "pin" } : null)} onChange={setPicked} title={t("officeTitle")} help={t("officeHelp")} />
        <Foot>{problem && <div className="mb-2"><ErrorBox error={problem} /></div>}<Btn onClick={save} loading={busy} disabled={!picked} testId="office-save">{t("saveIt")}</Btn></Foot>
      </>}
    </AppPage>
  );
}
