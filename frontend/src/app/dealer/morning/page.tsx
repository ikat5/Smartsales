"use client";
import { useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { MenuRow } from "@/components/app/MeParts";
import { Facts } from "@/components/app/Numbers";
import { Btn, Foot, PhotoRow, Stepper } from "@/components/app/patterns";
import { StatusPill } from "@/components/kit/status-pill";
import { Details, Empty, ErrorBox, Field, Loading, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import type { Stock } from "@/lib/dealerOps";
import { useLang, type Key } from "@/lib/i18n";
import { giveLines, worth, type BackLine, type Given, type Morning, type StockDay } from "@/lib/morning";
import { dhakaToday, isDay, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

const STATE = { waits: ["watch", "moWaits"], confirmed: ["good", "moConfirmed"], differs: ["problem", "moDiffers"], settled: ["good", "moSettled"] } as const;

function Man({ m, stock, past, prices, onSaved }: { m: Morning["salesmen"][number]; stock: Stock; past: boolean; prices: Map<number, number | null | undefined>; onSaved: () => void }) {
  const { t, lang } = useLang();
  const say = (k: Key, v: Record<string, string | number>) => digits(t(k, v), lang);
  const [changed, setChanged] = useState<Record<number, number>>({});
  const [key, setKey] = useState(() => crypto.randomUUID()); // the same key again is the same goods, so a lost answer never gives them twice
  const [more, setMore] = useState<Record<number, number>>({}); // extra goods, sent on their own
  const [moreKey, setMoreKey] = useState(() => crypto.randomUUID());
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const lines = giveLines(m.lines, changed), product = new Map(stock.products.map((p) => [p.id, p])), extra = giveLines([], more);
  const other = stock.products.filter((p) => (p.store > 0 || more[p.id]) && p.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 30);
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
      <StatusPill status={STATE[g.state][0]} label={t(STATE[g.state][1])} />{g.extra && <span className="ap-tag ml-2" data-tone="navy">{t("moExtraTag")}</span>}
      <ul className="mt-2">{g.lines.map((l) => <li key={l.product_id} className="flex justify-between gap-3 py-1"><span className="min-w-0 break-words">{l.name}</span><span className={l.counted !== null && l.counted !== l.qty ? "font-semibold text-problem-700" : "text-ink-2"}>{l.counted === null || l.counted === l.qty ? (l.amount == null ? say("nPieces", { n: l.qty }) : `${say("nPieces", { n: l.qty })} · ${money(l.amount, lang)}`) : say("moCounted", { n: l.counted, all: l.qty })}</span></li>)}</ul>
      {!!g.amount && <p className="ap-name text-right tabular-nums">{t("moTotal", { amount: money(g.amount, lang) })}</p>}
      {g.note && <p className="ap-text break-words">{g.note}</p>}
      {g.state === "differs" && <Btn kind="soft" onClick={() => void run(`/${g.id}/accept`, {}, t("moSettled"))} disabled={busy} testId="count-accept">{t("moAccept")}</Btn>}
    </li>
  );
  return (
    <>
      {m.given.length > 0 && <section><h2 className="ap-heading">{t("moGiven")}</h2><ul>{m.given.map(given)}</ul></section>}
      {!past && <><section>
        <h2 className="ap-heading">{t("moToGive")}</h2>
        <p className="ap-detail">{m.lines.length ? t("moWhy") : t("moNothing")}</p>
        <ul>{m.lines.map((l) => <li key={l.product_id}><PhotoRow testId="give-row" name={l.name} photo={{ name: l.name, path: product.get(l.product_id)?.picture, size: 48 }}
          fact={<>{say("moNeed", { n: l.need })}{l.have > 0 && `, ${say("moHas", { n: l.have })}`}{l.price != null && <span className="block tabular-nums" data-testid="give-amount">{money((changed[l.product_id] ?? l.suggested) * l.price, lang)}</span>}{l.short > 0 && <span className="block font-semibold text-problem-700">{say("moShort", { n: l.short })}</span>}</>}
          right={<Stepper product={l.name} qty={changed[l.product_id] ?? l.suggested} onChange={(n) => set(l.product_id, n)} first={Math.max(1, l.suggested)} />} /></li>)}</ul>
      </section>
      <Details summary={t("moExtra")}>
        <p className="mb-3 text-ink-2">{t("moExtraText")}</p>
        <Field label={t("findProduct")}><input type="search" className={inputCls} value={find} onChange={(e) => setFind(e.target.value)} /></Field>
        <ul>{other.map((p) => <li key={p.id}><PhotoRow testId="give-other" name={p.name} fact={<>{say("moStore", { n: p.store })}{!!more[p.id] && prices.get(p.id) != null && <span className="block tabular-nums">{money(more[p.id] * prices.get(p.id)!, lang)}</span>}</>} right={<Stepper product={p.name} qty={more[p.id] ?? 0} onChange={(n) => { setMore({ ...more, [p.id]: n }); setMoreKey(crypto.randomUUID()); setProblem(null); }} />} /></li>)}</ul>
        <Btn kind="soft" onClick={() => void run("", { salesman_id: m.id, lines: extra, client_key: moreKey, extra: true }, t("moSaved"))} disabled={busy || !extra.length} testId="give-extra">{t("moGiveExtra")}{extra.length > 0 && ` · ${money(worth(extra, prices), lang)}`}</Btn>
      </Details>
      <MenuRow icon="hand" label={t("tdClosings")} href="/dealer/closings" />
      <Foot>{problem && <div className="mb-2"><ErrorBox error={problem} /></div>}<Btn onClick={() => void run("", { salesman_id: m.id, lines, client_key: key }, t("moSaved"))} loading={busy} disabled={busy || !lines.length} testId="give">{t("moGive")}{lines.length > 0 && ` · ${money(worth(lines, prices), lang)}`}</Btn></Foot></>}
    </>
  );
}

function StockOfDay({ rows }: { rows: StockDay[] }) {
  const { t, lang } = useLang();
  const n = (v: number) => digits(String(v), lang);
  if (!rows.length) return null;
  return (
    <Details summary={`${t("moStock")} · ${money(rows.reduce((s, r) => s + (r.closing_amount ?? 0), 0), lang)}`}><ul className="space-y-4" data-testid="day-stock">{rows.map((r) => (
      <li key={r.product_id}><b className="ap-name">{r.name}</b>
        <Facts rows={([["moOpen", r.opening], ["moGot", r.received], ["moOut", r.given], ["moBackW", r.back], ["moRetW", r.returned]] as [Key, number][]).filter(([k, v]) => v || k === "moOpen").map(([k, v]): [string, string] => [t(k), n(v)]).concat([[t("moFree"), `${n(r.closing)}${r.closing_amount == null ? "" : ` · ${money(r.closing_amount, lang)}`}`]])} /></li>))}</ul></Details>
  );
}

const BACK_TONE = { asked: "watch", with_salesman: "watch", waiting: "problem", verified: "good", rejected: "problem" } as const;
function CameBack({ rows }: { rows: BackLine[] }) {
  const { t, lang } = useLang();
  return (
    <section data-testid="came-back"><h2 className="ap-heading">{t("moReturns")}</h2>
      {!rows.length ? <p className="ap-text text-ink-2">{t("moNoReturns")}</p> : <ul>{rows.map((r, i) => (
        <li key={i}><PhotoRow name={r.name} lead={<Glyph name="undo" />} fact={<>{digits(t("qtyPieces", { n: r.qty }), lang)}{r.amount != null && ` · ${money(r.amount, lang)}`}<span className="block">{[r.kind === "shop" ? t("moRt_shop", { shop: r.shop ?? "" }) : t("moRt_unsold"), r.salesman].filter(Boolean).join(", ")}</span></>}
          right={<StatusPill status={BACK_TONE[r.status]} label={t(`moRs_${r.status}`)} />} /></li>))}</ul>}
      {rows.some((r) => r.status === "waiting") && <Btn kind="soft" href="/dealer/returns">{t("moCheck")}</Btn>}
    </section>
  );
}

/** Goods for each salesman's day: the accepted orders on today's route are filled in. The salesman counts them on their own phone. */
export default function MorningPage() {
  const { t } = useLang();
  const { lang } = useLang(), today = dhakaToday();
  const [day, setDay] = useState(today);
  const { data, error, reload } = useApi<Morning>(`/trade/dealer/morning${day === today ? "" : `?day=${day}`}`), stock = useApi<Stock>("/trade/dealer/stock");
  const [who, setWho] = useState<number | null>(null);
  const failed = error ?? stock.error, again = () => { reload(); stock.reload(); };
  const m = data?.salesmen.find((x) => x.id === who) ?? data?.salesmen.find((x) => x.given.some((g) => g.state === "differs")) ?? data?.salesmen[0];
  const prices = new Map(data?.stock?.map((x) => [x.product_id, (x as StockDay & { price?: number | null }).price]));
  data?.salesmen.forEach((x) => x.lines.forEach((l) => prices.set(l.product_id, l.price)));
  return (
    <AppPage title={t("moGoods")} back="/dealer" ready={!!(data && stock.data) || !!failed}>
      <label className="ap-row justify-between"><span>{t("moDay")}: {digits(readableDay(day, today, lang) || day, lang)}</span><input type="date" className={`${inputCls} !w-40`} max={today} value={day} onChange={(e) => isDay(e.target.value) && setDay(e.target.value)} data-testid="morning-day" /></label>
      {failed ? <ErrorBox error={failed} onRetry={again} /> : !data || !stock.data ? <Loading what={t("moGoods")} />
        : !data.tracked ? <Empty title={t("moNoStock")} action={<Btn href="/dealer/stock">{t("tabStock")}</Btn>}>{t("moNoStockText")}</Empty>
        : !m ? <Empty title={t("liveNobody")} /> : (
          <>
            {data.past && <p className="ap-text text-ink-2" data-testid="morning-past">{t("moPast")}</p>}
            <StockOfDay rows={data.stock ?? []} />
            <ul className="grid gap-2 sm:grid-cols-2" aria-label={t("tdMen")}>{data.salesmen.map((x) => <li key={x.id}><button type="button" className="ap-box w-full text-left" aria-current={x.id === m.id} onClick={() => setWho(x.id)} data-testid="give-man"><b className="ap-name flex items-center gap-2">{x.name}{x.given.some((g) => g.state === "differs") && <Glyph name="warn" size={16} />}</b><span className="ap-detail block">{[x.market, digits(t("moManShops", { n: x.shops, amount: money(x.given_amount ?? 0, lang) }), lang)].filter(Boolean).join(" · ")}</span></button></li>)}</ul>
            <Man key={`${m.id}-${m.given.map((g) => `${g.id}${g.state}`).join()}`} m={m} stock={stock.data} past={!!data.past} prices={prices} onSaved={again} />
            <CameBack rows={data.back ?? []} />
            {!data.past && <div className="h-20" aria-hidden />}
          </>)}
    </AppPage>
  );
}
