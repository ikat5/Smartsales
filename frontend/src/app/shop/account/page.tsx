"use client";
import { useState } from "react";
import { ReturnRow } from "@/components/ReturnRow";
import { MessageRow, PaidForm, WrongEntry } from "@/components/ShopMessages";
import { AppPage } from "@/components/app/AppPage";
import { Glyph, type GlyphName } from "@/components/app/Glyph";
import { Btn, PhotoRow } from "@/components/app/patterns";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { Details, Empty, Loading, Notice } from "@/components/ui";
import { change, type Account, type Entry, type Return } from "@/lib/dealerOps";
import { payKey, type PayMethod } from "@/lib/delivery";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import type { MyShop, ShopProduct } from "@/lib/shop";
import type { Message } from "@/lib/trading";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../../sr/LoadFailed";
import { ReturnForm } from "../../sr/shops/order/ReturnForm";

const ICON: Partial<Record<Entry["kind"], GlyphName>> = { delivery: "box", payment: "hand", return: "undo" };
const SHOWN = 20;

/** What the shop owes, "I paid", every entry behind the number, and goods it wants to give back. */
export default function ShopAccountPage() {
  const { t, lang } = useLang();
  const shop = useApi<MyShop>("/shops/me"), open = !!shop.data?.can_order;
  const account = useApi<Account>(open ? "/shops/me/account" : null);
  const returns = useApi<{ returns: Return[] }>(open ? "/shops/me/returns" : null);
  const told = useApi<Message[]>(open ? "/shops/me/messages" : null);
  const products = useApi<ShopProduct[]>(open ? "/shops/me/products" : null);
  const [paying, setPaying] = useState(false);
  const [one, setOne] = useState<Entry | null>(null);
  const [all, setAll] = useState(false);
  const failed = shop.error ?? account.error ?? returns.error ?? products.error ?? told.error;
  if (failed) return <LoadFailed error={failed} onRetry={() => [shop, account, returns, products, told].forEach((x) => x.reload())} />;
  if (!shop.data || (open && (!account.data || !returns.data || !products.data))) return <Loading what={t("tabAccount")} />;
  if (!account.data || !returns.data || !products.data) return <AppPage title={t("tabAccount")}><Empty title={t("notYetOrder")} /></AppPage>;
  const a = account.data, day = (d: string) => digits(readableDay(d, dhakaToday(), lang) || d, lang);
  const name = (e: Entry) => t(`ac_${e.kind}` as Key, { no: e.order_no ?? "" }), how = (e: Entry) => e.method && t(e.method === "return" ? "pay_return" : e.method === "adjust" ? "pay_adjust" : payKey(e.method as PayMethod));
  const amount = (e: Entry) => <b className={`ap-name shrink-0 tabular-nums ${change(e) < 0 ? "text-good-700" : ""}`}>{change(e) < 0 && "− "}{money(Math.abs(change(e)), lang)}</b>;
  return (
    <div data-ready="1">
      <div className="ap-head"><div className="mx-auto max-w-[600px]">
        <h1 className="ap-heading py-2">{t("tabAccount")}</h1>
        <p className="ap-text">{t(a.owed < 0 ? "accAdvance" : "youOwe")}</p><p className="ap-figure" data-testid="owed">{money(Math.abs(a.owed), lang)}</p>
        {a.promised_day && <p className="ap-text">{t("paysOn", { day: day(a.promised_day) })}</p>}
        <div className="mt-4 pb-2"><Btn icon="hand" onClick={() => setPaying(true)} testId="i-paid">{t("msgPay")}</Btn></div>
      </div></div>
      <div className="ap-sheet"><div className="ap-screen !px-0 !pt-0 space-y-5" style={{ paddingBottom: "calc(24px + var(--menu, 64px))" }}>
        {a.unknown > 0 && <Notice kind="warn">{digits(t("accUnknown", { n: a.unknown }), lang)}</Notice>}
        {!!told.data?.length && <Details summary={digits(t("msgMineN", { n: told.data.length }), lang)}><ul className="space-y-4">{told.data.map((m) => <li key={m.id}><MessageRow m={m} /></li>)}</ul></Details>}
        <section><h2 className="ap-heading">{t("accEntries")}</h2>
          {!a.entries.length ? <p className="ap-text text-ink-2">{t("accEmpty")}</p> : <ul>{a.entries.slice(0, all ? undefined : SHOWN).map((e) => (
            <li key={`${e.kind}-${e.id}`}><PhotoRow testId="entry" onClick={() => setOne(e)} lead={<span className={change(e) < 0 ? "text-good-700" : ""}><Glyph name={ICON[e.kind] ?? "receipt"} size={28} /></span>} name={<>{name(e)}{e.reversed && <span className="ap-detail">, {t("reversed")}</span>}</>}
              fact={[day(e.day), how(e)].filter(Boolean).join(", ")} right={amount(e)} /></li>))}</ul>}
          {!all && a.entries.length > SHOWN && <button type="button" className="ap-link" onClick={() => setAll(true)}>{t("seeAll")}</button>}
        </section>
        <Details summary={t("retAsk")}><ReturnForm products={products.data} onSaved={returns.reload} /></Details>
        {returns.data.returns.length > 0 && <section><h2 className="ap-heading">{t("returns")}</h2><ul>{returns.data.returns.map((r) => <li key={r.id} className="py-3"><ReturnRow r={r} /></li>)}</ul></section>}
      </div></div>
      <Drawer open={paying} onOpenChange={setPaying} showSwipeHandle><DrawerContent lang={lang}><DrawerHeader><DrawerTitle className="ap-heading">{t("msgPay")}</DrawerTitle></DrawerHeader>
        <div className="min-h-0 overflow-y-auto px-5 pb-6"><PaidForm onSaved={() => { setPaying(false); told.reload(); }} /></div></DrawerContent></Drawer>
      <Drawer open={!!one} onOpenChange={(o) => { if (!o) setOne(null); }} showSwipeHandle><DrawerContent lang={lang}><DrawerHeader><DrawerTitle className="ap-heading">{one && name(one)}</DrawerTitle></DrawerHeader>
        {one && <div className="min-h-0 space-y-2 overflow-y-auto px-5 pb-6" data-testid="entry-detail">
          <p className="ap-stat">{amount(one)}</p>
          <p className="ap-detail">{[day(one.day), how(one), one.salesman, one.note].filter(Boolean).join(", ")}</p>
          {one.kind === "delivery" && <p className="ap-text">{one.credit == null ? t("accNotWritten") : one.credit > 0 ? t("accPaidThen", { amount: money(one.credit, lang) }) : null}</p>}
          {one.open != null && <p className="ap-text" data-testid="entry-open">{one.open > 0 ? t("accOpen", { amount: money(one.open, lang) }) : t("accPaid")}</p>}
          <p className="ap-detail">{t("accBalance", { amount: money(one.balance, lang) })}</p>
          {!one.reversed && one.kind !== "reversal" && <WrongEntry e={one} onSaved={() => { setOne(null); told.reload(); }} />}
        </div>}</DrawerContent></Drawer>
    </div>
  );
}
