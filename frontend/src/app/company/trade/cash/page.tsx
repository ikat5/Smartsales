"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Card, Empty, ErrorBox, Field, Loading, Notice, Page, Stat, Table, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { canDelete, cashPayload, taka, type CashBook, type DailyRow } from "@/lib/cash";
import type { Dealer } from "@/lib/dealers";
import { longDate } from "@/lib/format";
import { useApi } from "@/lib/useApi";

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in the user's own day

function Today() {
  const t = today();
  const daily = useApi<{ rows: DailyRow[] }>(`/trade/reports/daily-trade?date_from=${t}&date_to=${t}`);
  if (daily.error) return <ErrorBox error={daily.error} onRetry={daily.reload} />;
  if (!daily.data) return <Loading what="Loading today" />;
  const r = daily.data.rows[0];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="today">
      <Stat label="Dealers who lifted today" value={r?.lifted ?? 0} sub={`${r?.cartons ?? 0} cartons`} />
      <Stat label="Total sales today" value={`৳ ${taka(r?.sales ?? 0)}`} />
      <Stat label="Cash in today" value={`৳ ${taka(r?.cash_in ?? 0)}`} />
      <Stat label="Cash out today" value={`৳ ${taka(r?.cash_out ?? 0)}`} />
    </div>
  );
}

export default function CashPage() {
  const dealers = useApi<Dealer[]>("/trade/dealers");
  const [dealerId, setDealerId] = useState("");
  const [day, setDay] = useState(today);
  const [cashIn, setCashIn] = useState("");
  const [cashOut, setCashOut] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0); // a new value reloads the day summary after a change
  const book = useApi<CashBook>(`/trade/cash${dealerId ? `?dealer_id=${dealerId}` : ""}`);

  async function save() {
    const p = cashPayload(dealerId, day, cashIn, cashOut, note);
    if ("error" in p) return setError(p.error);
    setError(null); setBusy(true);
    try {
      await api("/trade/cash", { method: "POST", json: p.json });
      setSaved(true); setCashIn(""); setCashOut(""); setNote(""); book.reload(); setVersion((v) => v + 1);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function remove(id: number) {
    try {
      await api(`/trade/cash/${id}`, { method: "DELETE" });
      setSaved(false); book.reload(); setVersion((v) => v + 1);
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <Page title="Cash book" icon="truck" back={{ href: "/company/trade", label: "Trade" }} ready={!!dealers.data}
      intro="Cash in (payment received) and cash out (refund or credit) of each dealer, by day. Total sales are the value of what the dealer lifted.">
      {dealers.error && <ErrorBox error={dealers.error} onRetry={dealers.reload} />}
      {!dealers.data && !dealers.error && <Loading what="Loading dealers" />}
      {dealers.data && (
        <>
          <Today key={version} />
          <Card title="New entry" aside={<Link className="underline" href="/company/trade/accounts">Bank or mobile payment, or for one invoice</Link>}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Dealer">
                <select className={inputCls} value={dealerId} onChange={(e) => { setDealerId(e.target.value); setSaved(false); }} data-testid="cash-dealer">
                  <option value="">Pick a dealer</option>
                  {dealers.data.map((d) => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}
                </select>
              </Field>
              <Field label="Date" hint={day ? longDate(day) : undefined}><input type="date" className={inputCls} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
              <Field label="Note"><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <Field label="Cash in"><input aria-label="Cash in" inputMode="decimal" className={inputCls} value={cashIn} onChange={(e) => setCashIn(e.target.value)} data-testid="cash-in" /></Field>
              <Field label="Cash out"><input aria-label="Cash out" inputMode="decimal" className={inputCls} value={cashOut} onChange={(e) => setCashOut(e.target.value)} data-testid="cash-out" /></Field>
            </div>
            {error && <div className="mt-3"><ErrorBox error={error} /></div>}
            {saved && <div className="mt-3"><Notice>Saved.</Notice></div>}
            <div className="mt-3"><Button onClick={save} disabled={busy} testId="save-cash">{busy ? "Saving…" : "Save entry"}</Button></div>
          </Card>
          {dealers.data.length === 0 && <Notice>No dealers yet. Add one on the Dealers page first.</Notice>}
          {book.error && <ErrorBox error={book.error} onRetry={book.reload} />}
          {!book.data && !book.error && <Loading what="Loading entries" />}
          {book.data && (book.data.entries.length === 0 ? <Empty title="No cash entries in the last 30 days" /> : (
            <Card title={dealerId ? "Last 30 days of this dealer" : "Last 30 days, all dealers"}
              aside={`Cash in ${taka(book.data.cash_in)} · Cash out ${taka(book.data.cash_out)}`}>
              <Table testId="cash-entries" head={["Date", "Dealer", "Cash in", "Cash out", "Note", ""]}
                align={["left", "left", "right", "right", "left", "right"]}
                foot={["Total", "", taka(book.data.cash_in), taka(book.data.cash_out), "", ""]}
                rows={book.data.entries.map((e) => [e.day, `${e.dealer_code} · ${e.dealer}`, taka(e.cash_in), taka(e.cash_out), [e.method && e.kind !== "closing" && e.method, e.reference, e.note].filter(Boolean).join(", ") || "–",
                  canDelete(e) ? <Button key={e.id} kind="secondary" onClick={() => remove(e.id)} testId="delete-cash">Delete</Button> : e.kind === "closing" ? "Hand-over" : <Link key={e.id} className="underline" href="/company/trade/accounts">Account</Link>])} />
            </Card>
          ))}
        </>
      )}
    </Page>
  );
}
