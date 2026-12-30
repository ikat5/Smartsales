"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { longDate, stamp } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { Button, Card, ErrorBox, Field, Loading, Notice, Select, Table, inputCls } from "./ui";

type Moon = { event_key: string; day: string; status: string; source: string | null };
type Answer = { dates: Moon[]; weather?: { status: string; created_at: string; error: string | null } | null };
const NAME: Record<string, string> = { eid_ul_fitr: "Eid-ul-Fitr", eid_ul_adha: "Eid-ul-Adha", durga_puja_bijoya_dashami: "Durga Puja (Bijoya Dashami)" };

/** The platform admin confirms the day the moon decided; the calendar of all collected data follows. */
export function MoonDates() {
  const { data, error, reload } = useApi<Answer>("/admin/calendar");
  const [key, setKey] = useState("eid_ul_fitr");
  const [day, setDay] = useState("");
  const [msg, setMsg] = useState<{ kind: "success" | "problem"; text: string } | null>(null);
  return (
    <Card title="Festival dates and weather collection">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading festival dates" /> : (
        <div className="space-y-4">
          <p className="text-sm text-ink-2">Weather: {data.weather ? `${data.weather.status}, ${stamp(data.weather.created_at)}${data.weather.error ? `. ${data.weather.error}` : ""}` : "not collected yet"}</p>
          <Table testId="moon-dates" head={["Festival", "Day", "State"]} rows={data.dates.map((d) => [NAME[d.event_key] ?? d.event_key, longDate(d.day), d.status === "expected" ? "Expected, not confirmed" : "Confirmed"])} />
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <form className="grid items-end gap-3 sm:grid-cols-3" onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api("/admin/calendar", { method: "POST", json: { event_key: key, day } });
              setMsg({ kind: "success", text: `${NAME[key]} is confirmed for ${longDate(day)}.` });
              reload();
            } catch (err) {
              setMsg({ kind: "problem", text: (err as Error).message });
            }
          }}>
            <Select<string> label="Festival" value={key} onChange={setKey} options={Object.entries(NAME).map(([value, label]) => ({ value, label }))} />
            <Field label="Real day"><input type="date" required className={inputCls} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
            <Button type="submit">Confirm</Button>
          </form>
        </div>
      )}
    </Card>
  );
}
