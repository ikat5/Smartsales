"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useSession } from "@/components/Shell";
import { TerritoryMap } from "@/components/TerritoryMap";
import { MapLegend } from "@/components/kit/map-legend";
import { markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { Button, Card, Details, Empty, ErrorBox, Field, Loading, Notice, Page, Select, Table, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { longDate, num, plural } from "@/lib/format";
import { useUnits } from "@/lib/geo";
import { dhakaToday } from "@/lib/inbox";
import { changed, companyMap, suggested, WHY, withoutPlace, type Pick, type Suggestion, type Territories, type Territory } from "@/lib/territory";
import { useApi } from "@/lib/useApi";

type Item = { kind: string; dealer_id: number | null; [k: string]: unknown };
const NOBODY = { value: 0, label: "Nobody" };
const KIND = { market: "Market", area: "Drawn area", upazila: "Upazila", district: "District" } as const;

function End({ x, onSaved }: { x: Territory; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  if (!open) return <button className="text-sm underline" onClick={() => setOpen(true)}>{x.applied ? "End" : "Cancel"}</button>;
  async function save() {
    if (reason.trim().length < 3) return setProblem("Write the reason.");
    try { await api(`/trade/territories/${x.id}/end`, { method: "POST", json: { reason: reason.trim() } }); onSaved(); } catch (e) { setProblem((e as Error).message); }
  }
  return <div className="min-w-48 space-y-2 text-left"><Field label="Reason"><input className={inputCls} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>{problem && <ErrorBox error={problem} />}<Button kind="danger" onClick={save}>{x.applied ? "End it" : "Cancel it"}</Button></div>;
}

/** The company gives markets and areas to dealers. The salesmen's daily routes inside them stay the dealer's work. */
export default function AreasPage() {
  const { readOnly } = useSession();
  const { data: d, error, reload } = useApi<Territories>("/trade/territories");
  const [ask, setAsk] = useState(false);
  const idea = useApi<Suggestion>(ask ? "/trade/territories/suggestion" : null);
  const [pick, setPick] = useState<Pick>({});
  const [day, setDay] = useState(dhakaToday());
  const [reason, setReason] = useState("");
  const [how, setHow] = useState<"upazila" | "district" | "area">("upazila");
  const upazilas = useUnits("upazila").data, districts = useUnits("district").data;
  const [unit, setUnit] = useState("");
  const [name, setName] = useState("");
  const [to, setTo] = useState(0);
  const [corners, setCorners] = useState<[number, number][]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [only, setOnly] = useState(0);
  const mark = markFor(useTheme()), see = useMemo(() => (d ? companyMap(d, only) : null), [d, only]);
  if (error) return <Page title="Dealer areas"><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!d) return <Loading what="Loading areas" />;
  const active = d.dealers.filter((x) => x.active), options = [NOBODY, ...active.map((x) => ({ value: x.id, label: x.name }))];
  const nameOf = (i: number | null) => d.dealers.find((x) => x.id === i)?.name ?? "Nobody";
  const items = changed(d.markets, pick), why = new Map(idea.data?.rows.map((r) => [r.market_id, r]));
  const units = (how === "district" ? districts : upazilas)?.features.map((f) => ({ value: f.properties.id, label: f.properties.name })).sort((a, b) => a.label.localeCompare(b.label)) ?? [];
  async function publish(list: Item[], origin: "suggested" | "manual") {
    setBusy(true);
    setProblem(null);
    try {
      await api("/trade/territories/publish", { method: "POST", json: { from_day: day, items: list, origin, reason: reason.trim() || null } });
      toast.success(day > dhakaToday() ? `Published. It counts from ${longDate(day)}.` : "Published.");
      setPick({}); setAsk(false); setCorners([]); setName(""); setReason(""); setUnit("");
      reload();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  const area = (): Item => (how === "area" ? { kind: "area", boundary: corners, name: name.trim(), dealer_id: to || null } : { kind: how, unit_id: unit, dealer_id: to || null });
  const ready = how === "area" ? corners.length > 2 && name.trim().length > 1 : !!unit;
  const listRow = (x: Territory) => [KIND[x.kind], x.name, x.dealer ?? "Nobody", longDate(x.from_day)];
  return (
    <Page title="Dealer areas" back={{ href: "/company/trade", label: "Trade" }} intro="Which dealer serves which market. Dealers see their area; the daily routes of their salesmen stay their own work.">
      <Card title="Map">
        <div className="mb-3 max-w-sm"><Select label="Show the area of" value={only} onChange={setOnly} testId="area-only" options={[{ value: 0, label: "All dealers" }, ...active.map((x) => ({ value: x.id, label: x.name }))]} /></div>
        <TerritoryMap {...see!} focus={only} drawn={how === "area" ? corners : undefined} onCorner={how === "area" && !readOnly ? (p) => setCorners((c) => [...c, p]) : undefined} label="Dealers, markets and areas" className="h-[360px] sm:h-[480px]" />
        <MapLegend items={[{ color: mark.dealer, label: "Dealer, at the registered place" }, { color: mark.dealer, label: "Dealer without a registered place, shown in the middle of its markets", shape: "ring" }, { color: mark.dealer, label: "Market or area of a dealer, with its name", shape: "area" },
          { color: mark.shop, label: "Market without a drawn border" }, { color: mark.missed, label: "Market without a dealer", shape: "area" }, ...(only ? [{ color: mark.other, label: "Other dealers" }] : [])]} />
        {withoutPlace(d).length > 0 && <p className="mt-2 text-sm text-ink-2" data-testid="no-place">Without a registered place: {withoutPlace(d).map((x) => x.name).join(", ")}. <Link className="underline" href="/company/trade/dealers">Set it on the Dealers page</Link>.</p>}
      </Card>
      {!readOnly && (
        <Card title="When does it count?">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From"><input className={inputCls} type="date" min={dhakaToday()} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} data-testid="area-day" /></Field>
            <Field label="Reason (kept in the history)"><input className={inputCls} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="area-reason" /></Field>
          </div>
          {problem && <div className="mt-3"><ErrorBox error={problem} /></div>}
        </Card>
      )}
      <Card title="Markets" aside={!readOnly && <Button kind="secondary" onClick={() => { setAsk(true); if (idea.data) setPick(suggested(idea.data)); }} testId="suggest">Suggest</Button>}>
        {ask && (idea.error ? <ErrorBox error={idea.error} onRetry={idea.reload} /> : !idea.data ? <Loading what="Looking at places and shops" /> : (
          <Notice><p>{Object.keys(suggested(idea.data)).length ? `${plural(Object.keys(suggested(idea.data)).length, "change is", "changes are")} suggested. Nothing counts before you publish.` : "The suggestion changes nothing."}</p>
            {idea.data.without_place.length > 0 && <p>Without a place, so not suggested: {idea.data.without_place.join(", ")}.</p>}
            <div className="mt-2"><Button kind="secondary" onClick={() => setPick(suggested(idea.data!))} testId="use-suggestion">Put the suggestion in the list</Button></div></Notice>))}
        {!d.markets.length ? <Empty title="No markets yet">Add them on the Field page first.</Empty> : <Table testId="area-markets" head={["Market", "Area", "Shops", "Dealer now", readOnly ? "" : "Dealer", ask ? "Why" : ""]} align={["left", "left", "right", "left", "left", "left"]}
          rows={d.markets.map((x) => [x.name, [x.upazila, x.district].filter(Boolean).join(", ") || "–", num(x.shops), nameOf(x.dealer_id),
            readOnly ? "" : <select key="s" className={inputCls} aria-label={`Dealer of ${x.name}`} value={(x.id in pick ? pick[x.id] : x.dealer_id) ?? 0} onChange={(e) => setPick({ ...pick, [x.id]: Number(e.target.value) || null })}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>,
            ask && why.get(x.id) ? <span key="w">{WHY[why.get(x.id)!.why]}{why.get(x.id)!.km != null && `, about ${num(why.get(x.id)!.km, 1)} km`}</span> : ""])} />}
        {items.length > 0 && <div className="mt-3 flex flex-wrap gap-3"><Button onClick={() => publish(items, ask ? "suggested" : "manual")} loading={busy} testId="publish">Publish {plural(items.length, "change", "changes")}</Button><Button kind="secondary" onClick={() => setPick({})}>Undo</Button></div>}
      </Card>
      {!readOnly && (
        <Card title="Give a whole area">
          <div className="space-y-3">
            <p className="text-ink-2">All markets inside go to the dealer, also markets that are added later. A single market can still go to another dealer.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select label="Kind" value={how} onChange={(v) => { setHow(v); setUnit(""); }} testId="area-kind" options={[{ value: "upazila", label: "Upazila" }, { value: "district", label: "District" }, { value: "area", label: "Draw it on the map" }]} />
              {how === "area" ? <Field label="Name"><input className={inputCls} maxLength={200} value={name} onChange={(e) => setName(e.target.value)} data-testid="area-name" /></Field> : <Select label={KIND[how]} value={unit} onChange={setUnit} testId="area-unit" options={[{ value: "", label: "Pick one" }, ...units]} />}
              <Select label="Dealer" value={to} onChange={setTo} testId="area-dealer" options={options} />
            </div>
            {how === "area" && <p className="text-ink">Tap the corners on the map, in order: {corners.length} so far. {corners.length > 0 && <button className="underline" onClick={() => setCorners(corners.slice(0, -1))}>Remove the last</button>}</p>}
            <Button disabled={!ready || busy} loading={busy} onClick={() => publish([area()], "manual")} testId="area-publish">Publish the area</Button>
          </div>
        </Card>
      )}
      {d.waiting.length > 0 && <Card title="Comes later"><Table testId="area-waiting" head={["Kind", "Name", "Dealer", "From", ""]} rows={d.waiting.map((x) => [...listRow(x), readOnly ? "" : <End key="e" x={x} onSaved={reload} />])} /></Card>}
      {d.areas.length > 0 && <Card title="Areas that count now"><Table testId="area-now" head={["Kind", "Name", "Dealer", "From", ""]} rows={d.areas.map((x) => [...listRow(x), readOnly ? "" : <End key="e" x={x} onSaved={reload} />])} /></Card>}
      <Card><Details summary="History">{!d.history.length ? <p className="text-ink-2">None yet.</p> : <Table testId="area-history" head={["Kind", "Name", "Dealer", "From", "Until", "Reason", "By"]} rows={d.history.map((x) => [...listRow(x), x.to_day ? longDate(x.to_day) : "", x.reason ?? (x.origin === "existing" ? "Was so before areas were kept here" : ""), x.published_by ?? "–"])} />}</Details></Card>
    </Page>
  );
}
