"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { PhotoRow, Segments } from "@/components/app/patterns";
import { EmergencyView } from "@/components/Emergency";
import { Empty, ErrorBox, Loading } from "@/components/ui";
import type { EmergencyDetail, EmergencyList } from "@/lib/emergency";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { useApi } from "@/lib/useApi";

function One({ id }: { id: string }) {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<EmergencyDetail>(`/trade/emergencies/${id}`);
  return (
    <AppPage title={data?.salesman ?? t("emTitle")} back="/dealer/emergencies" ready={!!data || !!error}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("emTitle")} /> : <EmergencyView e={data} lang={lang} onDone={reload} />}
    </AppPage>
  );
}

function List() {
  const { t, lang } = useLang();
  const router = useRouter();
  const [show, setShow] = useState<"open" | "all">("open");
  const { data, error, reload } = useApi<EmergencyList>("/trade/emergencies");
  const rows = data?.rows.filter((e) => show === "all" || e.status !== "resolved");
  return (
    <AppPage title={t("emTitle")} back="/dealer" ready={!!data || !!error}>
      <Segments label={t("emTitle")} value={show} onChange={setShow} options={[{ value: "open", label: t("emOpen") }, { value: "all", label: t("emAll") }]} testId="em-show" />
      {error ? <ErrorBox error={error} onRetry={reload} /> : !rows ? <Loading what={t("emTitle")} /> : !rows.length ? <Empty title={t("emNone")}>{t("emNoneText")}</Empty>
        : <ul>{rows.map((e) => <li key={e.id}><PhotoRow testId="emergency-row" onClick={() => router.push(`/dealer/emergencies?id=${e.id}`)} name={e.salesman} photo={{ name: e.salesman }} fact={<>{t(`emt_${e.type}`)} · {digits(stamp(e.reported_at, lang), lang)}<span className="block">{t(`ems_${e.status}`)}</span></>} right={<Glyph name="right" size={18} />} /></li>)}</ul>}
    </AppPage>
  );
}

function Emergencies() {
  const id = useSearchParams().get("id");
  return id && /^\d+$/.test(id) ? <One key={id} id={id} /> : <List />;
}
export default function DealerEmergenciesPage() {
  return <Suspense><Emergencies /></Suspense>;
}
