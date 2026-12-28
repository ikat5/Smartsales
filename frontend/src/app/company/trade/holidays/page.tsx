"use client";
import { useState } from "react";
import { toast } from "sonner";
import { useSession } from "@/components/Shell";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Select, Table, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import type { Dealer } from "@/lib/dealers";
import { longDate, plural } from "@/lib/format";
import { useUnits } from "@/lib/geo";
import { dhakaToday } from "@/lib/inbox";
import { formOfHoliday, holidayPayload, type Holiday } from "@/lib/territory";
import { useApi } from "@/lib/useApi";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const flip = <T,>(all: T[], x: T) => (all.includes(x) ? all.filter((y) => y !== x) : [...all, x]);
const when = (h: Holiday) => (h.day ? longDate(h.day) : `Every ${DAYS[h.weekday!]}${h.from_day && h.from_day > dhakaToday() ? ` from ${longDate(h.from_day)}` : ""}${h.to_day ? ` until ${longDate(h.to_day)}` : ""}`);

function Boxes<T extends string | number>({ all, value, onChange, label }: { all: { value: T; label: string }[]; value: T[]; onChange: (v: T[]) => void; label: string }) {
  return <fieldset><legend className="text-sm font-medium text-ink">{label}</legend><ul className="mt-1 max-h-56 overflow-y-auto">{all.map((o) => <li key={o.value}><label className="flex min-h-10 items-center gap-3 text-ink"><input type="checkbox" className="h-5 w-5" checked={value.includes(o.value)} onChange={() => onChange(flip(value, o.value))} />{o.label}</label></li>)}</ul></fieldset>;
}

function HolidayCard({ h, onSaved, onClose }: { h?: Holiday; onSaved: () => void; onClose?: () => void }) {
  const [f, setF] = useState(() => formOfHoliday(h));
  const dealers = useApi<Dealer[]>("/trade/dealers").data ?? [], upazilas = useUnits("upazila").data?.features ?? [], districts = useUnits("district").data?.features ?? [];
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    const p = holidayPayload(f);
    if ("error" in p) return setProblem(p.error);
    setBusy(true);
    setProblem(null);
    try {
      await api(h ? `/trade/holidays/${h.id}` : "/trade/holidays", { method: h ? "PUT" : "POST", json: p.json });
      toast.success("The holiday is saved.");
      setF(formOfHoliday());
      onSaved();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <Card title={h ? `Change ${h.name}` : "New holiday"} aside={onClose && <button className="underline" onClick={onClose}>Close</button>}>
      <div className="space-y-3" data-testid="holiday-form">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Name"><input className={inputCls} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="holiday-name" /></Field>
          <Select label="How often" value={f.how} onChange={(how) => setF({ ...f, how })} testId="holiday-how" options={[{ value: "day", label: "One day" }, { value: "week", label: "Every week" }]} />
          {f.how === "day" ? <Field label="Date"><input className={inputCls} type="date" min={dhakaToday()} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} data-testid="holiday-day" /></Field> : <>
            <Select label="Day of the week" value={f.weekday} onChange={(weekday) => setF({ ...f, weekday })} testId="holiday-weekday" options={DAYS.map((label, value) => ({ value, label }))} />
            <Field label="From (empty: today)"><input className={inputCls} type="date" min={dhakaToday()} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
            <Field label="Until (empty: no end)"><input className={inputCls} type="date" min={dhakaToday()} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field></>}
          <Select label="For" value={f.who} onChange={(who) => setF({ ...f, who })} testId="holiday-who" options={[{ value: "all", label: "All dealers" }, { value: "dealers", label: "Some dealers" }, { value: "areas", label: "Some areas" }]} />
        </div>
        {f.who === "dealers" && <Boxes label="Dealers" all={dealers.map((d) => ({ value: d.id, label: d.name }))} value={f.dealers} onChange={(v) => setF({ ...f, dealers: v })} />}
        {f.who === "areas" && <Boxes label="Districts and upazilas" all={[...districts.map((x) => ({ value: x.properties.id, label: `${x.properties.name} (district)` })), ...upazilas.map((x) => ({ value: x.properties.id, label: x.properties.name }))]} value={f.areas} onChange={(v) => setF({ ...f, areas: v })} />}
        {problem && <ErrorBox error={problem} />}
        <Button onClick={save} loading={busy} testId="holiday-save">Save</Button>
      </div>
    </Card>
  );
}

/** The company's calendar. No day is a holiday unless it is written here. */
export default function HolidaysPage() {
  const { readOnly } = useSession();
  const { data, error, reload } = useApi<Holiday[]>("/trade/holidays");
  const [edit, setEdit] = useState<Holiday | null>(null);
  const [sure, setSure] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function remove(id: number) {
    setProblem(null);
    try { await api(`/trade/holidays/${id}`, { method: "DELETE" }); setSure(null); reload(); } catch (e) { setProblem((e as Error).message); }
  }
  return (
    <Page title="Holidays" back={{ href: "/company/trade", label: "Trade" }} intro="No route is planned on a holiday. Orders, payments, dues and stock stay open. No day is a holiday until you add it, also not Friday.">
      {!readOnly && <HolidayCard key={edit?.id ?? "new"} h={edit ?? undefined} onClose={edit ? () => setEdit(null) : undefined} onSaved={() => { setEdit(null); reload(); }} />}
      {problem && <ErrorBox error={problem} />}
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading holidays" /> : !data.length ? <Empty title="No holidays yet">Every day is a working day.</Empty> : (
        <Card title="Calendar"><Table testId="holidays" head={["When", "Name", "For", "", ""]} rows={data.map((h) => [when(h), h.name, [...h.dealer_names, ...h.area_names].join(", ") || "All dealers",
          h.plans > 0 ? `${plural(h.plans, "dealer has", "dealers have")} saved a plan for this day already` : "",
          readOnly ? "" : <span key="a" className="flex flex-wrap justify-end gap-3"><button className="underline" onClick={() => { setEdit(h); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Change</button>
            {sure === h.id ? <Button kind="danger" onClick={() => remove(h.id)} testId="holiday-remove-yes">Yes, remove</Button> : <button className="underline" onClick={() => setSure(h.id)}>Remove</button>}</span>])} /></Card>
      )}
    </Page>
  );
}
