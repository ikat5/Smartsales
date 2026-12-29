"use client";
import { useState } from "react";
import { toast } from "sonner";
import { useSession } from "@/components/Shell";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Empty, ErrorBox, Field, Loading, Notice, Page, Table, inputCls } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { approval, type CompanyOrder } from "@/lib/dealerApp";
import { longDate, num } from "@/lib/format";
import { dhakaToday } from "@/lib/inbox";
import { money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const STATUS = {
  asked: ["watch", "Waits for you"], approved: ["watch", "Approved, not sent"], rejected: ["problem", "Rejected"], sent: ["good", "Sent"], cancelled: ["problem", "Cancelled by the dealer"],
} as const;

function Order({ o, readOnly, reload }: { o: CompanyOrder; readOnly: boolean; reload: () => void }) {
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [answer, setAnswer] = useState("");
  const [day, setDay] = useState(dhakaToday()), [expected, setExpected] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null); // above the credit limit: asks for a second yes
  async function run(path: string, json: unknown, what: string) {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/company-orders/${o.id}/${path}`, { method: "POST", json });
      toast.success(what);
      reload();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) setOver(e.message);
      else setProblem((e as Error).message);
      setBusy(false);
    }
  }
  function decide(none: boolean, limit_ok = false) {
    const a = approval(o.lines, none ? Object.fromEntries(o.lines.map((l) => [l.product_id, "0"])) : typed);
    if (!a) return setProblem("Enter whole cartons, from 0 to what the dealer asked for.");
    if (a.less && !answer.trim()) return setProblem("Write why the dealer gets less; the dealer sees it.");
    void run("decide", { lines: a.lines, answer: answer.trim() || null, ...(expected ? { expected_day: expected } : {}), ...(limit_ok ? { limit_ok } : {}) }, a.lines.some((l) => l.cartons) ? "The order is approved." : "The order is rejected.");
  }
  const open = o.status === "asked" && !readOnly, decided = o.status !== "asked" && o.status !== "cancelled";
  return (
    <Card title={`${o.dealer}, ${longDate(o.asked_at.slice(0, 10))}`} aside={<StatusPill status={STATUS[o.status][0]} label={STATUS[o.status][1]} />}>
      <div className="space-y-4" data-testid="dealer-order">
        {o.note && <p className="break-words text-ink">{o.note}</p>}
        <Table head={["Product", "Asked, cartons", "Price of a carton", "Amount", ...(open ? ["Send, cartons"] : decided ? ["Approved"] : [])]} align={["left", "right", "right", "right", "right"]}
          rows={o.lines.map((l) => [l.name, num(l.cartons), money(l.price, "en"), money(Math.round((l.approved ?? l.cartons) * l.price * 100) / 100, "en"), ...(open ? [<input key="n" className={`${inputCls} !w-24 text-right tabular-nums`} inputMode="numeric" aria-label={`${l.name}: cartons to send`} data-testid="approve-qty"
            value={typed[l.product_id] ?? String(l.cartons)} onChange={(e) => { setTyped({ ...typed, [l.product_id]: e.target.value }); setOver(null); }} />] : decided ? [num(l.approved ?? 0)] : [])])} />
        <p className="font-semibold tabular-nums text-ink">Total {money(o.approved_total ?? o.total, "en")}{o.approved_total !== null && o.approved_total !== o.total && ` of ${money(o.total, "en")}`}</p>
        {o.answer && <p className="break-words text-ink-2">Your answer: {o.answer}</p>}
        {o.expected_day && <p className="text-ink-2" data-testid="expected">Expected at the dealer {longDate(o.expected_day)}</p>}
        {o.challan_no && <p className="text-ink" data-testid="challan">Challan {o.challan_no}, sent {longDate(o.sent_day!)}</p>}
        {open && (
          <>
            <Field label="Word to the dealer (needed when you send less)"><input className={inputCls} maxLength={500} value={answer} onChange={(e) => setAnswer(e.target.value)} data-testid="order-answer" /></Field>
            <div className="w-56"><Field label="Expected at the dealer on (optional)"><input className={inputCls} type="date" min={dhakaToday()} value={expected} onChange={(e) => setExpected(e.target.value)} data-testid="expected-day" /></Field></div>
            {over && <Notice kind="warn"><p>{over}</p><div className="mt-2"><Button kind="danger" onClick={() => decide(false, true)} loading={busy} testId="order-over">Approve above the limit</Button></div></Notice>}
            <div className="flex flex-wrap gap-3"><Button onClick={() => decide(false)} loading={busy} testId="order-approve">Approve</Button><Button kind="secondary" onClick={() => decide(true)} disabled={busy} testId="order-none">Send nothing</Button></div>
          </>
        )}
        {o.status === "approved" && !readOnly && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-44"><Field label="The goods leave on"><input className={inputCls} type="date" max={dhakaToday()} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} data-testid="send-day" /></Field></div>
            <Button onClick={() => run("send", { day }, "The challan is written.")} loading={busy} testId="order-send">Send goods and write challan</Button>
          </div>
        )}
        {problem && <ErrorBox error={problem} />}
      </div>
    </Card>
  );
}

/** What dealers want to buy: approve, then send with a numbered challan. The dealer counts the goods afterwards. */
export default function DealerOrdersPage() {
  const { readOnly } = useSession();
  const { data, error, reload } = useApi<CompanyOrder[]>("/trade/company-orders");
  return (
    <Page title="Orders from dealers" back={{ href: "/company/trade", label: "Trade" }} intro="Approve all, a part or none. Sending writes a challan and the lifting; the dealer counts the goods when they arrive.">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading orders" /> : !data.length ? <Empty title="No dealer has ordered yet">Dealers order under Buy from company in their app.</Empty>
        : data.map((o) => <Order key={`${o.id}-${o.status}`} o={o} readOnly={readOnly} reload={reload} />)}
    </Page>
  );
}
