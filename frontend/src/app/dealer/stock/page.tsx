"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { BarAction } from "@/components/kit/bottom-bar";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Details, Empty, ErrorBox, Field, Loading, Notice, Page, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { STOCK_KINDS, needsSalesman, stockKey, stockLines, type Stock, type StockKind } from "@/lib/dealerOps";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { useApi } from "@/lib/useApi";
import { BottomBar } from "../BottomBar";

type Move = { id: number; at: string; kind: string; qty: number; product: string; salesman: string | null; order_no: string | null; note: string | null };

function History() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<Move[]>("/trade/dealer/stock/history");
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading what={t("loading")} />;
  if (!data.length) return <p className="text-base text-ink-2">{t("stNoHistory")}</p>;
  return (
    <ul className="divide-y divide-hairline text-base">
      {data.map((m) => (
        <li key={m.id} className="py-2">
          <div className="flex justify-between gap-2 text-ink"><span className="min-w-0 break-words">{m.product}</span><span className="tabular-nums">{digits(t("qtyPieces", { n: m.qty }), lang)}</span></div>
          <div className="break-words text-ink-2">{[t(stockKey(m.kind)), m.salesman, m.order_no, m.note, digits(stamp(m.at, lang), lang)].filter(Boolean).join(" · ")}</div>
        </li>
      ))}
    </ul>
  );
}

function Entry({ stock, onSaved, onCancel }: { stock: Stock; onSaved: () => void; onCancel: () => void }) {
  const { t } = useLang();
  const [kind, setKind] = useState<StockKind>(stock.tracked ? "receive" : "count");
  const [man, setMan] = useState(0);
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sent = useRef<{ body: string; key: string } | null>(null);
  async function save() {
    const lines = stockLines(typed, kind);
    if (needsSalesman(kind) && !man) return setProblem(t("stNeedMan"));
    if (!lines.length) return setProblem(t("stNeedQty"));
    const body = { kind, lines, salesman_id: needsSalesman(kind) ? man : null, note: note.trim() || null }, text = JSON.stringify(body);
    if (sent.current?.body !== text) sent.current = { body: text, key: crypto.randomUUID() };
    setBusy(true);
    setProblem(null);
    try {
      await api("/trade/dealer/stock", { method: "POST", json: { ...body, client_key: sent.current.key } });
      toast.success(t("stSaved"));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Card title={t("stWrite")}>
      <div className="space-y-3" data-testid="stock-form">
        <Select label={t("stKind")} value={kind} onChange={setKind} testId="stock-kind" options={STOCK_KINDS.map((k) => ({ value: k, label: t(stockKey(k)) }))} />
        {needsSalesman(kind) && <Select label={t("stSalesman")} value={man} onChange={setMan} testId="stock-man" options={[{ value: 0, label: "–" }, ...stock.salesmen.map((m) => ({ value: m.id, label: m.name }))]} />}
        <p className="text-base text-ink-2">{t(kind === "count" ? "stCountHelp" : "stQtyHelp")}</p>
        <ul className="divide-y divide-hairline">
          {stock.products.map((p) => (
            <li key={p.id}><label className="flex items-center justify-between gap-3 py-2 text-base text-ink"><span className="min-w-0 break-words">{p.name}</span>
              <input className={`${inputCls} !w-24 !min-h-12 shrink-0 !text-base text-center tabular-nums`} inputMode="numeric" value={typed[p.id] ?? ""} data-testid="stock-qty" onChange={(e) => setTyped({ ...typed, [p.id]: e.target.value })} /></label></li>
          ))}
        </ul>
        <Field label={t("returnNote")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={save} loading={busy} testId="stock-save">{t("saveIt")}</Button>
          <Button size="lg" kind="secondary" onClick={onCancel} disabled={busy}>{t("cancelForm")}</Button>
        </div>
      </div>
    </Card>
  );
}

/** What lies in the dealer's store and with each salesman. */
export default function StockPage() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<Stock>("/trade/dealer/stock");
  const [writing, setWriting] = useState(false);
  if (error) return <Page title={t("tabStock")}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data) return <Loading what={t("tabStock")} />;
  if (!data.products.length) return <Page title={t("tabStock")}><Empty title={t("noProducts")}>{t("noProductsText")}</Empty></Page>;
  const n = (v: number) => digits(String(v).replace("-", "−"), lang);
  return (
    <Page title={t("tabStock")}>
      {!data.tracked && <Notice><b>{t("stStart")}.</b> {t("stStartText")}</Notice>}
      {writing ? <Entry stock={data} onCancel={() => setWriting(false)} onSaved={() => { setWriting(false); reload(); }} /> : (
        <>
          <Card>
            <ul className="divide-y divide-hairline">
              {data.products.map((p) => (
                <li key={p.id} className="space-y-1 py-3 text-base" data-testid="stock-row">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words font-medium text-ink">{p.name}</span>{data.tracked && p.low && <StatusPill status="problem" label={t("stLow")} />}</div>
                  {data.tracked && (
                    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-ink-2">
                      {([["stStore", p.store], ["stMen", p.with_salesmen], ["stOrdered", p.ordered], ["stFree", p.free], ["stDamaged", p.damaged]] as const).map(([k, v]) => (
                        (v !== 0 || k === "stStore" || k === "stFree") && <div key={k} className="flex gap-1"><dt>{t(k)}</dt><dd className="font-semibold tabular-nums text-ink">{n(v)}</dd></div>
                      ))}
                    </dl>
                  )}
                  {p.days_left != null && <div className="text-ink-2">{digits(t("stDays", { n: Math.round(p.days_left) }), lang)}</div>}
                </li>
              ))}
            </ul>
          </Card>
          {data.salesmen.filter((m) => m.stock.length).map((m) => (
            <Card key={m.id} title={m.name}>
              <ul className="text-base">{m.stock.map((s) => <li key={s.product_id} className="flex justify-between gap-2 py-1 text-ink"><span className="min-w-0 break-words">{s.name}</span><span className="tabular-nums">{n(s.qty)}</span></li>)}</ul>
            </Card>
          ))}
          <Details summary={t("stHistory")}><History /></Details>
          <BottomBar><BarAction><Button size="lg" onClick={() => setWriting(true)} testId="stock-write">{t("stWrite")}</Button></BarAction></BottomBar>
        </>
      )}
    </Page>
  );
}
