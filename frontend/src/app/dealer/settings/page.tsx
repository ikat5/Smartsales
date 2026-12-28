"use client";
import { useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { MenuRow, Settings } from "@/components/app/MeParts";
import { MyHolidays } from "@/components/app/MyHolidays";
import { Btn, PhotoRow } from "@/components/app/patterns";
import { Glyph } from "@/components/app/Glyph";
import { Details, ErrorBox, Field, Loading, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { longDay } from "@/lib/appLook";
import type { DayOff, RouteNumbers } from "@/lib/dealerApp";
import type { DealerToday } from "@/lib/dealerOps";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { digits } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const NUMBERS = ["extra_km", "extra_min", "early_min", "near_km", "most", "many", "visit_radius_m", "visit_accuracy_m"] as const;

function DaysOff() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<DayOff[]>("/trade/dealer/days-off");
  const men = useApi<DealerToday>("/trade/dealer/today").data?.salesmen.filter((m) => m.id) ?? [];
  const [day, setDay] = useState("");
  const [who, setWho] = useState(0);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function run(act: () => Promise<unknown>) {
    setBusy(true);
    setProblem(null);
    try { await act(); setDay(""); setName(""); reload(); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <section>
      <h2 className="ap-heading">{t("offTitle")}</h2>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("offTitle")} /> : !data.length ? <p className="ap-text text-ink-2">{t("offNone")}</p>
        : <ul>{data.map((d) => <li key={d.id}><PhotoRow testId="day-off" name={digits(longDay(d.day, lang), lang)} lead={<Glyph name="calendar" />} fact={[d.salesman ?? t("offAll"), d.name].filter(Boolean).join(", ")}
          right={<button type="button" className="ap-round text-problem-700" aria-label={t("offDelete")} disabled={busy} onClick={() => void run(() => api(`/trade/dealer/days-off/${d.id}`, { method: "DELETE" }))}><Glyph name="erase" /></button>} /></li>)}</ul>}
      <Details summary={t("offAdd")}><div className="space-y-3">
        <Field label={t("offDay")}><input type="date" className={inputCls} min={dhakaToday()} value={day} onChange={(e) => setDay(e.target.value)} data-testid="off-day" /></Field>
        <Select label={t("offWho")} value={who} onChange={setWho} options={[{ value: 0, label: t("offAll") }, ...men.map((m) => ({ value: m.id!, label: m.name }))]} />
        <Field label={t("offName")}><input className={inputCls} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Btn kind="soft" disabled={!day || busy} testId="off-save" onClick={() => void run(() => api("/trade/dealer/days-off", { method: "POST", json: { day, salesman_id: who || null, name: name.trim() || null } }))}>{t("offAdd")}</Btn>
      </div></Details>
      {problem && <ErrorBox error={problem} />}
    </section>
  );
}

function RouteRules({ first }: { first: RouteNumbers }) {
  const { t } = useLang();
  const [d, setD] = useState(first);
  const [text, setText] = useState(() => Object.fromEntries(NUMBERS.map((k) => [k, String(first[k])])));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    const numbers = Object.fromEntries(NUMBERS.map((k) => [k, Number(text[k])]));
    if (NUMBERS.some((k) => !text[k].trim() || !Number.isFinite(numbers[k]))) return setProblem(t("rsNumber"));
    setBusy(true);
    setProblem(null);
    try { await api("/trade/dealer/route-settings", { method: "PUT", json: { ...numbers, end: d.end } }); toast.success(t("rsSaved")); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <section>
      <h2 className="ap-heading">{t("rsTitle")}</h2>
      <Field label={t("rsEnd")}><input type="time" className={inputCls} value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} /></Field>
      <Details summary={t("rsMore")}><div className="space-y-3">{NUMBERS.map((k) => <Field key={k} label={t(`rs_${k}` as Key)}><input inputMode="decimal" className={inputCls} value={text[k]} onChange={(e) => setText({ ...text, [k]: e.target.value })} data-testid={`rs-${k}`} /></Field>)}</div></Details>
      {problem && <ErrorBox error={problem} />}
      <div className="mt-3"><Btn onClick={save} loading={busy} testId="rs-save">{t("saveIt")}</Btn></div>
    </section>
  );
}

export default function DealerSettingsPage() {
  const { t } = useLang();
  const { data, error, reload } = useApi<RouteNumbers>("/trade/dealer/route-settings");
  return (
    <AppPage title={t("meSettings")} back="/dealer" ready={!!data || !!error}>
      <MenuRow icon="map" label={t("officeTitle")} href="/dealer/office" />
      <MyHolidays />
      <DaysOff />
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("rsTitle")} /> : <RouteRules first={data} />}
      <Settings role="dealer" />
    </AppPage>
  );
}
