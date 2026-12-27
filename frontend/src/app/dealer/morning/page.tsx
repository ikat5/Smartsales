"use client";
import { useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { MenuRow } from "@/components/app/MeParts";
import { Btn, Foot, PhotoRow, Stepper } from "@/components/app/patterns";
import { StatusPill } from "@/components/kit/status-pill";
import { Details, Empty, ErrorBox, Field, Loading, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import type { Stock } from "@/lib/dealerOps";
import { useLang, type Key } from "@/lib/i18n";
import { giveLines, type Given, type Morning } from "@/lib/morning";
import { digits } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const STATE = { waits: ["watch", "moWaits"], confirmed: ["good", "moConfirmed"], differs: ["problem", "moDiffers"], settled: ["good", "moSettled"] } as const;

function Man({ m, stock, onSaved }: { m: Morning["salesmen"][number]; stock: Stock; onSaved: () => void }) {
  const { t, lang } = useLang();
  const say = (k: Key, v: Record<string, string | number>) => digits(t(k, v), lang);
  const [changed, setChanged] = useState<Record<number, number>>({});
  const [key, setKey] = useState(() => crypto.randomUUID()); // the same key again is the same goods, so a lost answer never gives them twice
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const lines = giveLines(m.lines, changed), product = new Map(stock.products.map((p) => [p.id, p])), listed = new Set(m.lines.map((l) => l.product_id));
  const other = stock.products.filter((p) => !listed.has(p.id) && (p.store > 0 || changed[p.id]) && p.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 30);
  const set = (id: number, n: number) => { setChanged({ ...changed, [id]: n }); setKey(crypto.randomUUID()); setProblem(null); };
  async function run(path: string, json: unknown, done: string) {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/morning${path}`, { method: "POST", json });
      toast.success(done);
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const given = (g: Given) => (
    <li key={g.id} className="py-3" data-testid="given">
      <StatusPill status={STATE[g.state][0]} label={t(STATE[g.state][1])} />
      <ul className="mt-2">{g.lines.map((l) => <li key={l.product_id} className="flex justify-between gap-3 py-1"><span className="min-w-0 break-words">{l.name}</span><span className={l.counted !== null && l.counted !== l.qty ? "font-semibold text-problem-700" : "text-ink-2"}>{l.counted === null || l.counted === l.qty ? say("nPieces", { n: l.qty }) : say("moCounted", { n: l.counted, all: l.qty })}</span></li>)}</ul>
      {g.note && <p className="ap-text break-words">{g.note}</p>}
      {g.state === "differs" && <Btn kind="soft" onClick={() => void run(`/${g.id}/accept`, {}, t("moSettled"))} disabled={busy} testId="count-accept">{t("moAccept")}</Btn>}
    </li>
  );
  return (
    <>
      {m.given.length > 0 && <section><h2 className="ap-heading">{t("moGiven")}</h2><ul>{m.given.map(given)}</ul></section>}
      <section>
        <h2 className="ap-heading">{t("moToGive")}</h2>
        <p className="ap-detail">{m.lines.length ? t("moWhy") : t("moNothing")}</p>
        <ul>{m.lines.map((l) => <li key={l.product_id}><PhotoRow testId="give-row" name={l.name} photo={{ name: l.name, path: product.get(l.product_id)?.picture, size: 48 }}
          fact={<>{say("moNeed", { n: l.need })}{l.have > 0 && `, ${say("moHas", { n: l.have })}`}{l.short > 0 && <span className="block font-semibold text-problem-700">{say("moShort", { n: l.short })}</span>}</>}
          right={<Stepper product={l.name} qty={changed[l.product_id] ?? l.suggested} onChange={(n) => set(l.product_id, n)} first={Math.max(1, l.suggested)} />} /></li>)}</ul>
      </section>
      <Details summary={t("moOther")}>
        <Field label={t("findProduct")}><input type="search" className={inputCls} value={find} onChange={(e) => setFind(e.target.value)} /></Field>
        <ul>{other.map((p) => <li key={p.id}><PhotoRow testId="give-other" name={p.name} fact={say("moStore", { n: p.store })} right={<Stepper product={p.name} qty={changed[p.id] ?? 0} onChange={(n) => set(p.id, n)} />} /></li>)}</ul>
      </Details>
      <MenuRow icon="hand" label={t("tdClosings")} href="/dealer/closings" />
      <div className="h-20" aria-hidden />
      <Foot>{problem && <div className="mb-2"><ErrorBox error={problem} /></div>}<Btn onClick={() => void run("", { salesman_id: m.id, lines, client_key: key }, t("moSaved"))} loading={busy} disabled={busy || !lines.length} testId="give">{t("moGive")}</Btn></Foot>
    </>
  );
}

/** Goods for each salesman's day: the accepted orders on today's route are filled in. The salesman counts them on their own phone. */
export default function MorningPage() {
  const { t } = useLang();
  const { data, error, reload } = useApi<Morning>("/trade/dealer/morning"), stock = useApi<Stock>("/trade/dealer/stock");
  const [who, setWho] = useState<number | null>(null);
  const failed = error ?? stock.error, again = () => { reload(); stock.reload(); };
  const m = data?.salesmen.find((x) => x.id === who) ?? data?.salesmen.find((x) => x.given.some((g) => g.state === "differs")) ?? data?.salesmen[0];
  return (
    <AppPage title={t("moGoods")} back="/dealer" ready={!!(data && stock.data) || !!failed}>
      {failed ? <ErrorBox error={failed} onRetry={again} /> : !data || !stock.data ? <Loading what={t("moGoods")} />
        : !data.tracked ? <Empty title={t("moNoStock")} action={<Btn href="/dealer/stock">{t("tabStock")}</Btn>}>{t("moNoStockText")}</Empty>
        : !m ? <Empty title={t("liveNobody")} /> : (
          <>
            {data.salesmen.length > 1 && <div className="ap-tabs" role="tablist">{data.salesmen.map((x) => <button key={x.id} type="button" role="tab" aria-selected={x.id === m.id} onClick={() => setWho(x.id)} data-testid="give-man">{x.name}{x.given.some((g) => g.state === "differs") && <Glyph name="warn" size={16} />}</button>)}</div>}
            <Man key={`${m.id}-${m.given.map((g) => `${g.id}${g.state}`).join()}`} m={m} stock={stock.data} onSaved={again} />
          </>)}
    </AppPage>
  );
}
