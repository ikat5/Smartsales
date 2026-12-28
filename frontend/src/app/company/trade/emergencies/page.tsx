"use client";
import { useState } from "react";
import { useSession } from "@/components/Shell";
import { EmStatus, EmergencyView } from "@/components/Emergency";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Select, Stat, Table, inputCls } from "@/components/ui";
import type { Dealer } from "@/lib/dealers";
import { STATUSES, TYPES, type EmStatus as St, type EmType, type EmergencyDetail, type EmergencyList } from "@/lib/emergency";
import { num, stamp } from "@/lib/format";
import { translate } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

function One({ id, readOnly, onChanged, onClose }: { id: number; readOnly: boolean; onChanged: () => void; onClose: () => void }) {
  const { data, error, reload } = useApi<EmergencyDetail>(`/trade/emergencies/${id}`);
  return <Card title={data ? `${data.salesman}, ${data.dealer ?? "no dealer"}` : "Emergency"} aside={<button className="underline" onClick={onClose}>Close</button>}>{error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading the report" /> : <EmergencyView e={data} lang="en" readOnly={readOnly} onDone={() => { reload(); onChanged(); }} />}</Card>;
}

/** Every emergency the salesmen reported, with the answers of the dealers and the time they took. */
export default function EmergenciesPage() {
  const { readOnly } = useSession();
  const dealers = useApi<Dealer[]>("/trade/dealers").data ?? [], men = useApi<{ id: number; name: string | null; ext_id: string }[]>("/field/salesmen").data ?? [];
  const [f, setF] = useState({ dealer: 0, man: 0, type: "" as EmType | "", status: "" as St | "", from: "", to: "" });
  const [open, setOpen] = useState<number | null>(null);
  const q = new URLSearchParams(Object.entries({ dealer_id: f.dealer || "", salesman_id: f.man || "", type: f.type, status: f.status, date_from: f.from, date_to: f.to }).filter(([, v]) => v).map(([k, v]) => [k, String(v)]));
  const { data, error, reload } = useApi<EmergencyList>(`/trade/emergencies${q.size ? `?${q}` : ""}`);
  const all = <T extends string>(label: string, keys: readonly T[], prefix: "emt" | "ems") => [{ value: "" as T | "", label }, ...keys.map((k) => ({ value: k as T | "", label: translate("en", `${prefix}_${k}` as "emt_tyre") }))];
  return (
    <Page title="Emergencies" back={{ href: "/company/trade", label: "Trade" }} intro="Broken vehicles, accidents and blocked roads that salesmen reported, and what their dealers did.">
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Select label="Dealer" value={f.dealer} onChange={(dealer) => setF({ ...f, dealer })} testId="f-dealer" options={[{ value: 0, label: "All" }, ...dealers.map((d) => ({ value: d.id, label: d.name }))]} />
          <Select label="Salesman" value={f.man} onChange={(man) => setF({ ...f, man })} testId="f-man" options={[{ value: 0, label: "All" }, ...men.map((x) => ({ value: x.id, label: x.name ?? x.ext_id }))]} />
          <Select label="Type" value={f.type} onChange={(type) => setF({ ...f, type })} testId="f-type" options={all("All", TYPES, "emt")} />
          <Select label="Status" value={f.status} onChange={(status) => setF({ ...f, status })} testId="f-status" options={all("All", STATUSES, "ems")} />
          <Field label="From"><input className={inputCls} type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="Until"><input className={inputCls} type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        </div>
      </Card>
      {open != null && <One key={open} id={open} readOnly={readOnly} onChanged={reload} onClose={() => setOpen(null)} />}
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading emergencies" /> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Open now" value={num(data.open)} /><Stat label="Reports" value={num(data.rows.length)} /><Stat label="Usual time to the first answer" value={data.response_min == null ? "–" : `${num(data.response_min)} min`} /><Stat label="Usual time to the end" value={data.resolution_min == null ? "–" : `${num(data.resolution_min)} min`} /></div>
        {!data.rows.length ? <Empty title="No emergencies found" /> : <Card><Table testId="emergencies" head={["Reported", "Salesman", "Dealer", "Type", "Status", "Shops left", "First answer", ""]} align={["left", "left", "left", "left", "left", "right", "right", "right"]}
          rows={data.rows.map((e) => [stamp(e.reported_at), e.salesman, e.dealer ?? "–", translate("en", `emt_${e.type}`), <EmStatus key="s" e={e} lang="en" />, num(e.affected), e.response_min == null ? "–" : `${num(e.response_min)} min`,
            <Button key="o" kind="secondary" onClick={() => { setOpen(e.id); window.scrollTo({ top: 0, behavior: "smooth" }); }} testId="em-open">Open</Button>])} /></Card>}
      </>}
    </Page>
  );
}
