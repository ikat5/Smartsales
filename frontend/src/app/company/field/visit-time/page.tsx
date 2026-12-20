"use client";
import { useEffect, useState } from "react";
import { ReportPage } from "@/components/ReportPage";
import { Button, Card, ErrorBox, Field, Loading, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { visitRule } from "@/lib/report";
import { alertLimits, parseVisitSettings, type VisitTimeSettings } from "@/lib/visitTime";

const SETTINGS = "/field/settings/visit-time";

type Loaded = ReturnType<typeof useApi<VisitTimeSettings & { default: boolean }>>;

function Settings({ data, error, loading, reload }: Loaded) {
  const [planned, setPlanned] = useState("");
  const [tolerance, setTolerance] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (data) { setPlanned(String(data.planned_visit_min)); setTolerance(String(data.visit_tolerance_min)); }
  }, [data]);

  async function save() {
    const r = parseVisitSettings(planned, tolerance);
    setSaved(false);
    if (!r.ok) return setMsg(r.error);
    try {
      await api(SETTINGS, { method: "PUT", json: r.value });
      setMsg(null); setSaved(true); reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  const limits = data && alertLimits(data);
  return (
    <Card title="Planned visit time" aside="One value for the whole company. Visits shorter or longer than this, beyond the tolerance, raise an alert when the visit ends.">
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!data && loading && <Loading what="Loading settings" />}
      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Planned minutes per visit"><input className={inputCls} inputMode="decimal" value={planned} onChange={(e) => setPlanned(e.target.value)} data-testid="planned-min" /></Field>
          <Field label="Tolerance (minutes)"><input className={inputCls} inputMode="decimal" value={tolerance} onChange={(e) => setTolerance(e.target.value)} data-testid="tolerance-min" /></Field>
          <div className="flex items-end"><Button onClick={save}>Save</Button></div>
        </div>
      )}
      {limits && <p className="mt-3 text-sm text-slate-600">Alert below {limits.shortBelow} min and above {limits.longAbove} min{data?.default ? " (the standard setting)" : ""}.</p>}
      {saved && <p className="mt-2 text-sm text-teal-800">Saved. It applies to visits that end from now on.</p>}
      {msg && <div className="mt-3"><ErrorBox error={msg} /></div>}
    </Card>
  );
}

export default function VisitTimePage() {
  const settings = useApi<VisitTimeSettings & { default: boolean }>(SETTINGS); // one fetch: the settings card and the row rule share it
  return (
    <ReportPage
      title="Visit time"
      icon="chart"
      endpoint="/field/reports/visit-time"
      status={visitRule(settings.data)}
      intro="How long each salesman stays in a shop, next to what they sell there. Group by person, market or region."
    >
      {() => <Settings {...settings} />}
    </ReportPage>
  );
}
