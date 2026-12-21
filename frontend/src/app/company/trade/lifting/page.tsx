"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Card, ErrorBox, Field, Loading, Notice, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import type { Dealer } from "@/lib/dealers";
import { longDate } from "@/lib/format";
import { amountOf, entryOf, payload, totalOf, type Entry, type LiftingRow } from "@/lib/liftings";
import { useApi } from "@/lib/useApi";

type Form = { dealer: { id: number; code: string; name: string }; day: string; lines: LiftingRow[]; total: number };
const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in the user's own day
const taka = (n: number) => n.toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Sheet({ form, onSaved }: { form: Form; onSaved: () => void }) {
  const [entries, setEntries] = useState<Record<number, Entry>>(() => Object.fromEntries(form.lines.map((r) => [r.product_id, entryOf(r)])));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (id: number, patch: Partial<Entry>) => { setSaved(false); setEntries((m) => ({ ...m, [id]: { ...m[id], ...patch } })); };

  async function save() {
    const p = payload(form.lines, entries);
    if ("error" in p) return setError(p.error);
    setError(null); setBusy(true);
    try {
      await api("/trade/liftings", { method: "PUT", json: { dealer_id: form.dealer.id, day: form.day, lines: p.lines } });
      setSaved(true); onSaved();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Card title={`${form.dealer.code} · ${form.dealer.name}, ${form.day}`} aside="Lifting counts as primary sales">
      <div className="max-h-[75vh] overflow-auto">
        <table className="min-w-full text-sm tabular-nums" data-testid="lifting-sheet">
          <thead><tr className="text-[13px] text-slate-600">
            <th scope="col" className="sticky top-0 left-0 z-[3] whitespace-nowrap bg-white py-2 pr-3 text-left font-medium shadow-[inset_0_-1px_0_var(--color-line)] sm:left-auto sm:z-[2]">Product</th>
            <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white py-2 pr-3 text-right font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Pieces per carton</th>
            <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white py-2 pr-3 text-right font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Trade price</th>
            <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white py-2 pr-3 text-right font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Cartons</th>
            <th scope="col" className="sticky top-0 z-[2] whitespace-nowrap bg-white py-2 text-right font-medium shadow-[inset_0_-1px_0_var(--color-line)]">Amount</th>
          </tr></thead>
          <tbody>
            {form.lines.map((r) => {
              const e = entries[r.product_id];
              const shown = e.amount ?? (amountOf(r, e) ?? "");
              return (
                <tr key={r.product_id} className="border-b border-slate-100">
                  <td className="sticky left-0 z-[1] bg-white py-1.5 pr-3 sm:static sm:bg-transparent"><div className="font-medium">{r.name}</div><div className="text-xs text-slate-500">{r.sku}</div></td>
                  <td className="py-1.5 pr-3 text-right">{r.case_size ?? "–"}</td>
                  <td className="py-1.5 pr-3 text-right">{r.ptr ?? "no price"}</td>
                  <td className="py-1.5 pr-3 text-right"><input aria-label={`Cartons of ${r.name}`} inputMode="decimal" className={`${inputCls} w-24 text-right tabular-nums`} value={e.cartons} onChange={(x) => set(r.product_id, { cartons: x.target.value })} /></td>
                  <td className="py-1.5 text-right"><input aria-label={`Amount of ${r.name}`} inputMode="decimal" className={`${inputCls} w-32 text-right tabular-nums`} value={shown} placeholder={r.ptr ? "" : "enter amount"} onChange={(x) => set(r.product_id, { amount: x.target.value })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && <div className="mt-3"><ErrorBox error={error} /></div>}
      {saved && <div className="mt-3"><Notice>Saved.</Notice></div>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">Total <b data-testid="lifting-total">৳ {taka(totalOf(form.lines, entries))}</b></div>
        <Button onClick={save} disabled={busy} testId="save-lifting">{busy ? "Saving…" : "Save lifting"}</Button>
      </div>
    </Card>
  );
}

export default function LiftingPage() {
  const dealers = useApi<Dealer[]>("/trade/dealers");
  const [dealerId, setDealerId] = useState("");
  const [day, setDay] = useState(today);
  const form = useApi<Form>(dealerId && day ? `/trade/liftings?dealer_id=${dealerId}&day=${day}` : null);

  return (
    <Page title="Lifting" icon="truck" back={{ href: "/company/trade", label: "Trade" }} ready={!!dealers.data}
      intro="What a dealer lifts from the company, product by product in cartons. The amount is cartons x pieces per carton x trade price; you can change it.">
      {dealers.error && <ErrorBox error={dealers.error} onRetry={dealers.reload} />}
      {!dealers.data && !dealers.error && <Loading what="Loading dealers" />}
      {dealers.data && (
        <>
          <Card>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Dealer">
                <select className={inputCls} value={dealerId} onChange={(e) => setDealerId(e.target.value)} data-testid="lifting-dealer">
                  <option value="">Pick a dealer</option>
                  {dealers.data.map((d) => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}
                </select>
              </Field>
              <Field label="Date" hint={day ? longDate(day) : undefined}><input type="date" className={inputCls} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
            </div>
            <p className="mt-2 text-xs text-slate-500">Many days at once? Upload a CSV or Excel file of the type <b>lifting</b> on the <Link href="/company/upload" className="text-teal-800 hover:underline">Data</Link> page.</p>
          </Card>
          {dealers.data.length === 0 && <Notice>No dealers yet. Add one on the Dealers page first.</Notice>}
          {form.error && <ErrorBox error={form.error} onRetry={form.reload} />}
          {dealerId && !form.data && !form.error && <Loading what="Loading products" />}
          {form.data && <Sheet key={`${form.data.dealer.id}-${form.data.day}`} form={form.data} onSaved={form.reload} />}
        </>
      )}
    </Page>
  );
}
