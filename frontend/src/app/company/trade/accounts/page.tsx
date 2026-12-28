"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useSession } from "@/components/Shell";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Details, Empty, ErrorBox, Field, Loading, Notice, Page, Select, Stat, Table, inputCls } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { AGES, canTakeBack, openInvoices, payment, type DealerAccount, type Entry, type Policy, type Receivables } from "@/lib/dealerAccount";
import { PAY_METHODS, parseAmount, payKey, type PayMethod } from "@/lib/delivery";
import { longDate, plural } from "@/lib/format";
import { translate } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const m = (v: number) => money(v, "en");
const KIND: Record<Entry["kind"], string> = { delivery: "Goods", payment: "Payment", refund: "Money back", opening: "Older due", credit: "Credit", reversal: "Taken back" };
const age = (k: (typeof AGES)[number]) => translate("en", `caa_${k}`);
const methodWord = (x: string | null) => (PAY_METHODS.includes(x as PayMethod) ? translate("en", payKey(x as PayMethod)) : "");

function PayForm({ a, onSaved }: { a: DealerAccount; onSaved: () => void }) {
  const empty = { day: dhakaToday(), amount: "", method: "cash" as PayMethod, reference: "", note: "", to: {} as Record<string, string> };
  const [f, setF] = useState(empty);
  const [ask, setAsk] = useState<{ word: string; yes: "again" | "advance" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  const set = (x: Partial<typeof f>) => { setF({ ...f, ...x }); setAsk(null); };
  const invoices = openInvoices(a);
  async function save(yes: Record<string, boolean> = {}) {
    const p = payment(f);
    if ("error" in p) return setProblem(p.error);
    const amount = Number(p.json.amount), advance = Math.round((amount - Math.max(a.balance, 0)) * 100) / 100;
    if (advance > 0 && !yes.advance) return setAsk({ word: `${a.dealer.name} owes ${m(Math.max(a.balance, 0))}. ${m(advance)} stays as an advance.`, yes: "advance" });
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealers/${a.dealer.id}/payments`, { method: "POST", json: { ...p.json, ...yes, client_key: key.current } });
      key.current = crypto.randomUUID();
      toast.success("The payment is booked.");
      setF(empty);
      setAsk(null);
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) setAsk({ word: e.message, yes: "again" });
      else setProblem((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <div className="space-y-3" data-testid="pay-form">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Amount"><input className={inputCls} inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} data-testid="pay-amount" /></Field>
        <Field label="Date"><input className={inputCls} type="date" max={dhakaToday()} value={f.day} onChange={(e) => e.target.value && set({ day: e.target.value })} /></Field>
        <Select label="Paid by" value={f.method} onChange={(method) => set({ method })} testId="pay-how" options={PAY_METHODS.map((x) => ({ value: x, label: methodWord(x) }))} />
        <Field label={f.method === "cash" ? "Receipt number (you may leave this out)" : "Transaction number"}><input className={inputCls} maxLength={64} value={f.reference} onChange={(e) => set({ reference: e.target.value })} data-testid="pay-ref" /></Field>
        <Field label="Note"><input className={inputCls} maxLength={500} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      </div>
      {invoices.length > 0 && <Details summary="Choose the invoices it pays"><div className="space-y-3">
        <p className="text-ink-2">Leave this empty to pay the oldest invoice first.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{invoices.map((e) => <Field key={e.day} label={`${e.invoice}, ${m(e.open!)} open`}><input className={inputCls} inputMode="decimal" value={f.to[e.day] ?? ""} onChange={(x) => set({ to: { ...f.to, [e.day]: x.target.value } })} data-testid="pay-invoice" /></Field>)}</div>
      </div></Details>}
      {problem && <ErrorBox error={problem} />}
      {ask ? <Notice kind="warn"><p>{ask.word}</p><div className="mt-2 flex flex-wrap gap-2"><Button onClick={() => save({ [ask.yes]: true, ...(ask.yes === "again" ? { advance: true } : {}) })} loading={busy} testId="pay-yes">{ask.yes === "again" ? "Book it a second time" : "Book it with the advance"}</Button><Button kind="secondary" onClick={() => setAsk(null)}>Cancel</Button></div></Notice>
        : <Button onClick={() => save()} loading={busy} testId="pay-save">Book the payment</Button>}
    </div>
  );
}

function Correct({ a, onSaved }: { a: DealerAccount; onSaved: () => void }) {
  const [kind, setKind] = useState<"opening" | "credit">("credit");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  async function save() {
    const v = parseAmount(amount);
    if (typeof v !== "number" || v <= 0) return setProblem("Enter the amount, with at most 2 decimals.");
    if (note.trim().length < 3) return setProblem("Write the reason.");
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealers/${a.dealer.id}/corrections`, { method: "POST", json: { day: dhakaToday(), kind, amount: v, note: note.trim(), client_key: key.current } });
      key.current = crypto.randomUUID();
      setAmount(""); setNote("");
      onSaved();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <Details summary="Older due or credit"><div className="space-y-3">
      <p className="text-ink-2">No money moves. A due from before this system adds to what the dealer owes; a credit for missing or broken goods takes off.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Select label="What" value={kind} onChange={setKind} options={[{ value: "credit", label: "Credit to the dealer" }, { value: "opening", label: "Older due" }]} />
        <Field label="Amount"><input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="fix-amount" /></Field>
        <Field label="Reason"><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="fix-note" /></Field>
      </div>
      {problem && <ErrorBox error={problem} />}
      <Button kind="secondary" onClick={save} loading={busy} testId="fix-save">Book it</Button>
    </div></Details>
  );
}

function TakeBack({ e, onSaved }: { e: Entry; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!open) return <button className="text-sm underline" onClick={() => setOpen(true)} data-testid="take-back">Take back</button>;
  async function save() {
    if (reason.trim().length < 3) return setProblem("Write the reason.");
    setBusy(true);
    try { await api(`/trade/cash/${e.id}/reverse`, { method: "POST", json: { reason: reason.trim() } }); onSaved(); } catch (x) { setProblem((x as Error).message); setBusy(false); }
  }
  return <div className="min-w-48 space-y-2 text-left"><Field label="Reason"><input className={inputCls} maxLength={500} value={reason} onChange={(x) => setReason(x.target.value)} data-testid="take-back-why" /></Field>{problem && <ErrorBox error={problem} />}<Button kind="danger" onClick={save} loading={busy} testId="take-back-yes">Take back</Button></div>;
}

function Limit({ a, onSaved }: { a: DealerAccount; onSaved: () => void }) {
  const [text, setText] = useState(a.credit.limit == null ? "" : String(a.credit.limit));
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    const v = parseAmount(text);
    if (v === "invalid") return setProblem("Enter an amount, or nothing for no limit.");
    setProblem(null);
    try { await api(`/trade/dealers/${a.dealer.id}/credit-limit`, { method: "PUT", json: { limit: v } }); toast.success("The limit is saved."); onSaved(); } catch (e) { setProblem((e as Error).message); }
  }
  return <div><div className="flex flex-wrap items-end gap-3"><div className="w-48"><Field label="Credit limit (empty: none)"><input className={inputCls} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} data-testid="limit" /></Field></div><Button kind="secondary" onClick={save} testId="limit-save">Save limit</Button></div>{problem && <ErrorBox error={problem} />}</div>;
}

function Account({ id, readOnly, onChanged, onClose }: { id: number; readOnly: boolean; onChanged: () => void; onClose: () => void }) {
  const { data: a, error, reload } = useApi<DealerAccount>(`/trade/dealers/${id}/account`);
  const saved = () => { reload(); onChanged(); };
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!a) return <Loading what="Loading the account" />;
  const c = a.credit, over = c.room != null && c.room < 0;
  return (
    <Card title={a.dealer.name} aside={<button className="underline" onClick={onClose}>Close</button>}>
      <div className="space-y-5" data-testid="account">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label={a.balance < 0 ? "Paid in advance" : "Owes now"} value={m(Math.abs(a.balance))} />
          <Stat label="Used of the credit" value={m(c.exposure)} sub={c.limit == null ? "No limit" : `of ${m(c.limit)}`} />
          <Stat label="Orders not answered" value={m(c.requested)} sub={a.policy.count_requests ? "counts" : "does not count"} />
          <Stat label="Approved, not sent" value={m(c.approved)} sub={a.policy.count_approved ? "counts" : "does not count"} />
        </div>
        {over && <Notice kind="problem">{m(-c.room!)} over the credit limit.</Notice>}
        {a.unpriced > 0 && <Notice kind="warn">{plural(a.unpriced, "delivery line has", "delivery lines have")} no price, so the due is too low.</Notice>}
        {!readOnly && <><PayForm a={a} onSaved={saved} /><Limit a={a} onSaved={saved} /><Correct a={a} onSaved={saved} /></>}
        {!a.entries.length ? <Empty title="No entries yet" /> : <Table testId="entries" head={["Date", "What", "Number", "Adds", "Takes off", "Open", "Balance", ""]} align={["left", "left", "left", "right", "right", "right", "right", "right"]}
          rows={a.entries.map((e, i) => [longDate(e.day), <span key="k">{KIND[e.kind]}{e.kind !== "delivery" && methodWord(e.method) && `, ${methodWord(e.method)}`}{e.reversed && <span className="text-problem-700"> (taken back)</span>}{e.note && <span className="block break-words text-ink-2">{e.note}</span>}</span>,
            [e.invoice, ...e.challans, e.reference].filter(Boolean).join(", ") || "–", e.debit ? m(e.debit) : "", e.credit ? m(e.credit) : "", e.open ? m(e.open) : "", m(e.balance), !readOnly && canTakeBack(e) ? <TakeBack key={i} e={e} onSaved={saved} /> : ""])} />}
      </div>
    </Card>
  );
}

function PolicyCard({ first, onSaved }: { first: Policy; onSaved: () => void }) {
  const [p, setP] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const box = (k: keyof Policy, text: string) => <label className="flex min-h-10 items-center gap-3 text-ink"><input type="checkbox" className="h-5 w-5" checked={p[k]} onChange={() => setP({ ...p, [k]: !p[k] })} />{text}</label>;
  async function save() {
    setProblem(null);
    try { await api("/trade/credit-policy", { method: "PUT", json: p }); toast.success("The rules are saved."); onSaved(); } catch (e) { setProblem((e as Error).message); }
  }
  return <Details summary="Rules of the credit limit"><div className="space-y-2">{box("count_requests", "Orders that wait for an answer count")}{box("count_approved", "Approved cartons that are not sent yet count")}{box("block", "Above the limit nothing can be approved (without this, a second yes is enough)")}{problem && <ErrorBox error={problem} />}<Button kind="secondary" onClick={save} testId="policy-save">Save rules</Button></div></Details>;
}

/** What every dealer owes the company, how old it is, and the payments. */
export default function AccountsPage() {
  const { readOnly } = useSession();
  const { data: d, error, reload } = useApi<Receivables>("/trade/receivables");
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Page title="Dealer accounts" back={{ href: "/company/trade", label: "Trade" }} ready={!!d} intro="Goods sent add to what a dealer owes; payments take off. Nothing is deleted: a wrong payment is taken back with a reason.">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what="Loading accounts" /> : <>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><Stat label="All dealers owe" value={m(d.total)} />{AGES.map((k) => <Stat key={k} label={age(k)} value={m(d.dealers.reduce((s, x) => s + x.ages[k], 0))} />)}</div>
        {open != null && <Account key={open} id={open} readOnly={readOnly} onChanged={reload} onClose={() => setOpen(null)} />}
        {!d.dealers.length ? <Empty title="No dealers yet" /> : <Card title="Dealers"><Table testId="receivables" head={["Dealer", "Goods sent", "Paid", "Owes", "Older than 60 days", "Limit", "Free", ""]} align={["left", "right", "right", "right", "right", "right", "right", "right"]}
          rows={d.dealers.map((x) => [x.name, m(x.sent), m(x.paid), m(x.balance), m(x.ages.d61_90 + x.ages.older), x.credit.limit == null ? "None" : m(x.credit.limit),
            x.credit.room == null ? "–" : x.credit.room < 0 ? <StatusPill key="p" status="problem" label={`${m(-x.credit.room)} over`} /> : m(x.credit.room), <button key="o" className="underline" aria-label={`Open ${x.name}`} onClick={() => { setOpen(x.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Open</button>])} /></Card>}
        {!readOnly && <Card><PolicyCard first={d.policy} onSaved={reload} /></Card>}
        <Card title="The books" aside={<StatusPill status={d.books.balanced ? "good" : "problem"} label={d.books.balanced ? "Balanced" : "Not balanced"} testId="books" />}>
          <Table head={["Account", "Debit", "Credit"]} align={["left", "right", "right"]} rows={d.books.accounts.map((x) => [x.account.replaceAll("_", " "), m(x.debit), m(x.credit)])} foot={["Total", m(d.books.debit), m(d.books.credit)]} />
        </Card>
      </>}
    </Page>
  );
}
