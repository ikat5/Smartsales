"use client";
import { useState } from "react";
import { toast } from "sonner";
import { StatusPill } from "@/components/kit/status-pill";
import { Sheet } from "@/components/kit/sheet";
import { PhotoRow } from "@/components/ShopPhotos";
import { Button, Card, Empty, ErrorBox, Field, Loading, Notice, Select, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { stamp } from "@/lib/format";
import { translate, type Key, type Lang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits } from "@/lib/order";
import { APP_STATUS, eventKey, FAR_M, isOpen, mapLink, optionLabel, requestView, type RequestView, type Claim as ShopClaim, type Request, type RequestDetail } from "@/lib/shop";
import { Tabs } from "@/components/app/Numbers";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { LoadFailed } from "@/app/sr/LoadFailed";

const big = `${inputCls} !min-h-12 !text-base`;
type T = (k: Key, v?: Record<string, string | number>) => string;
const texts = (lang: Lang): T => (k, v) => translate(lang, k, v);

function Decide({ d, lang, company, onDone }: { d: RequestDetail; lang: Lang; company: boolean; onDone: (closed: boolean) => void }) {
  const t = texts(lang);
  const [market, setMarket] = useState(d.market_id ?? 0);
  const [salesman, setSalesman] = useState(d.salesman_id ?? d.salesmen[0]?.id ?? 0);
  const [due, setDue] = useState(d.due_day ?? "");
  const [route, setRoute] = useState(d.routes[0]?.id ?? 0);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(what: string, path: string, method: string, json: unknown, closed = false) {
    setBusy(what);
    setProblem(null);
    try {
      await api(`/shops/applications/${d.id}/${path}`, { method, json });
      toast.success(t(closed ? "reqDone" : "evAssigned"));
      onDone(closed);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const decide = (decision: "approve" | "reject" | "revisit") => run(decision, "decide", "POST", { decision, reason: reason.trim() || null, route_id: decision === "approve" ? route || null : null }, true);
  const canSend = d.status === "pending" || d.status === "assigned";
  const canMove = company && canSend;

  if (!isOpen(d)) return null;
  return (
    <div className="space-y-5 border-t border-hairline pt-4">
      {d.dealer === null && <Notice kind="warn">{t("reqNoDealer")}</Notice>}
      {canMove && (
        <div className="space-y-3">
          <Select label={t("reqMarket")} value={market} onChange={setMarket} testId="req-market" options={[{ value: 0, label: "–" }, ...d.markets.map((m) => ({ value: m.id, label: m.name }))]} />
          <Button size="lg" kind="secondary" disabled={!market || market === d.market_id || !!busy} loading={busy === "move"} testId="req-move"
            onClick={async () => { setBusy("move"); setProblem(null); try { await api(`/shops/applications/${d.id}/market`, { method: "PUT", json: { market_id: market } }); onDone(false); } catch (e) { setProblem((e as Error).message); } finally { setBusy(null); } }}>{t("reqMove")}</Button>
        </div>
      )}
      {canSend && d.dealer !== null && (d.salesmen.length ? (
        <div className="space-y-3">
          <Select label={t("reqSalesman")} value={salesman} onChange={setSalesman} testId="req-salesman" options={d.salesmen.map((s) => ({ value: s.id, label: s.name }))} />
          <Field label={t("reqDue")}><input className={big} type="date" min={dhakaToday()} value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          <Button size="lg" onClick={() => run("assign", "assign", "POST", { salesman_id: salesman, due_day: due || null })} disabled={!!busy} loading={busy === "assign"} testId="req-assign">{t(d.status === "assigned" ? "reqReassign" : "reqAssign")}</Button>
        </div>
      ) : <Notice kind="warn">{t("reqNoSalesmen")}</Notice>)}
      {d.status === "visited" && !d.claim && <Select label={t("reqRoute")} value={route} onChange={setRoute} testId="req-route" options={d.routes.length ? d.routes.map((r) => ({ value: r.id, label: `${r.name} (${r.market})` })) : [{ value: 0, label: "–" }]} />}
      <Field label={t("reqReason")} hint={t("reqReasonHelp")}><input className={big} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="req-reason" /></Field>
      {problem && <ErrorBox error={problem} />}
      <div className="flex flex-wrap gap-2">
        {d.status === "visited" && !d.claim && <Button size="lg" onClick={() => decide("approve")} disabled={!!busy || !route} loading={busy === "approve"} testId="req-approve">{t("reqApprove")}</Button>}
        {d.status === "visited" && <Button size="lg" kind="secondary" onClick={() => decide("revisit")} disabled={!!busy || !reason.trim()} loading={busy === "revisit"} testId="req-revisit">{t("reqRevisit")}</Button>}
        <Button size="lg" kind="danger" onClick={() => decide("reject")} disabled={!!busy || !reason.trim()} loading={busy === "reject"} testId="req-reject">{t("reqReject")}</Button>
      </div>
    </div>
  );
}

const HOW = ["visit", "call", "papers"] as const;
/** The owner says that a shop of our list is theirs. The dealer checks it with other means than the phone number, and answers. */
function ClaimCheck({ d, claim, lang, company, onDone }: { d: RequestDetail; claim: ShopClaim; lang: Lang; company: boolean; onDone: (closed: boolean) => void }) {
  const t = texts(lang);
  const [how, setHow] = useState<(typeof HOW)[number]>("visit");
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = claim.rivals.length > 0 || (claim.has_account && !company);
  async function save() {
    if (!reason.trim()) return setProblem(t("reqReasonHelp"));
    if (claim.has_account && !sure) return setSure(true);
    setBusy(true);
    setProblem(null);
    try {
      await api(`/shops/applications/${d.id}/link`, { method: "POST", json: { verified_how: how, reason: reason.trim(), replace: sure } });
      toast.success(t("reqDone"));
      onDone(true);
    } catch (e) { setProblem((e as Error).message); setBusy(false); }
  }
  return (
    <section className="space-y-3 rounded-xl border border-hairline-strong p-4" data-testid="claim-check">
      <h3 className="font-semibold text-ink">{t("clmBox", { shop: claim.name })}</h3>
      <p className="text-ink">{t("clmFile")}: {[claim.owner_name, claim.phone && digits(claim.phone, lang), claim.address, claim.distance_m != null && digits(t("wayM", { m: claim.distance_m }), lang)].filter(Boolean).join(", ") || "–"}</p>
      {claim.phone && <p className="text-ink-2">{t(claim.same_phone ? "clmSame" : "clmOtherNo")}</p>}
      <p className="text-ink-2">{t("clmCheck")}</p>
      {claim.has_account && <Notice kind="warn">{t("clmHas")}</Notice>}
      {claim.rivals.length > 0 && <Notice kind="warn">{t("clmRivals", { names: claim.rivals.map((r) => `${r.owner_name} (${digits(r.phone, lang)})`).join(", ") })}</Notice>}
      {isOpen(d) && !stop && <>
        <Select label={t("clmHow")} value={how} onChange={setHow} testId="claim-how" options={HOW.map((h) => ({ value: h, label: t(`clmh_${h}`) }))} />
        <Field label={t("reqReason")}><input className={big} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="claim-reason" /></Field>
        {sure && <Notice kind="warn">{t("clmMove")}</Notice>}
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" onClick={save} loading={busy} testId="claim-ok">{t("clmOk")}</Button>
      </>}
    </section>
  );
}

function Detail({ id, lang, company, onDone }: { id: number; lang: Lang; company: boolean; onDone: (closed: boolean) => void }) {
  const t = texts(lang);
  const n = (v: number) => digits(String(v), lang);
  const req = useApi<RequestDetail>(`/shops/applications/${id}`);
  if (req.error) return <LoadFailed error={req.error} onRetry={req.reload} />;
  if (!req.data) return <Loading what={t("shopRequests")} />;
  const d = req.data, base = `/shops/applications/${id}/photos`;
  return (
    <div className="space-y-5 text-base leading-relaxed" data-testid="request-detail">
      <StatusPill status={APP_STATUS[d.status].status} label={t(APP_STATUS[d.status].label)} testId="request-status" />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        {([["fOwner", d.owner_name], ["fType", optionLabel(lang, "type", d.shop_type)], ["address", d.address], ["area", d.area], ["reqMarket", d.market], ["roleDealer", d.dealer]] as const).map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-ink-2">{t(k)}</dt><dd className="min-w-0 break-words text-ink">{v ?? "–"}</dd></div>
        ))}
      </dl>
      <p className="flex flex-wrap gap-x-5">
        {d.phone ? <a className="inline-flex min-h-12 items-center underline" href={`tel:${d.phone}`}>{digits(d.phone, lang)}</a> : <span className="inline-flex min-h-12 items-center text-ink-2">{t("nsNoPhone")}</span>}
        <a className="inline-flex min-h-12 items-center underline" href={mapLink(d)} target="_blank" rel="noreferrer">{t("verifyMap")}</a>
      </p>
      {d.location_source === "pin" && <p className="text-ink-2">{t("reqPinned")}</p>}
      <PhotoRow base={base} photos={d.photos} lang={lang} />
      {d.status === "assigned" && d.salesman && d.due_day && <Notice>{t("reqWaiting", { name: d.salesman, day: readableDay(d.due_day, dhakaToday(), lang) || d.due_day })}</Notice>}
      {d.duplicates.length > 0 && (
        <Notice kind="warn">
          <strong>{t("reqDuplicate")}</strong>
          <ul data-testid="duplicates">{d.duplicates.map((x) => <li key={`${x.kind}-${x.id}`}>{x.name ?? x.owner_name ?? `#${x.id}`}{x.distance_m != null && `, ${n(x.distance_m)} m`}: {x.signs.map((s) => optionLabel(lang, "dup", s)).join(", ")}</li>)}</ul>
        </Notice>
      )}
      {d.visits.map((v) => (
        <section key={v.id} className="space-y-3 rounded-xl border border-hairline p-4" data-testid="visit">
          <h3 className="font-semibold text-ink">{t("reqVisitBy", { name: v.salesman ?? "–" })}, {digits(stamp(v.visited_at, lang), lang)}</h3>
          <StatusPill status={v.distance_m > FAR_M ? "problem" : "good"} label={digits(t("reqFar", { m: Math.round(v.distance_m) }), lang)} />
          <ul>{Object.entries(v.checklist).map(([k, ok]) => <li key={k} className={ok ? "text-ink" : "font-semibold text-problem-700"}>{optionLabel(lang, "check", k)}: {t(ok ? "answerYes" : "answerNo")}</li>)}</ul>
          {v.note && <p className="break-words text-ink">{v.note}</p>}
          <PhotoRow base={base} photos={v.photos} lang={lang} />
        </section>
      ))}
      {d.claim && <ClaimCheck d={d} claim={d.claim} lang={lang} company={company} onDone={(closed) => { req.reload(); onDone(closed); }} />}
      <Decide key={`${d.status}-${d.market_id}-${d.salesman_id}`} d={d} lang={lang} company={company} onDone={(closed) => { req.reload(); onDone(closed); }} />
      <section>
        <h3 className="font-semibold text-ink">{t("appHistory")}</h3>
        <ol className="mt-2 space-y-2">
          {d.events.map((e, i) => { const k = eventKey(e.kind); return <li key={i} className="text-ink-2"><span className="text-ink">{k ? t(k) : e.kind}</span>, {digits(stamp(e.ts, lang), lang)}{e.reason && <span className="block break-words">{e.reason}</span>}</li>; })}
        </ol>
      </section>
    </div>
  );
}

/** Shops that ask to join: the dealer sees its own, management (`company`) all of them and picks the market where no dealer is near. */
export function ShopRequests({ lang, company = false }: { lang: Lang; company?: boolean }) {
  const t = texts(lang);
  const list = useApi<Request[]>("/shops/applications");
  const [show, setShow] = useState<RequestView>("all");
  useRefresh(ORDERS_MS, list.reload); // a shop that signs up now shows by itself
  const [id, setId] = useState<number | null>(null);
  if (list.error) return <LoadFailed error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading what={t("shopRequests")} />;
  const rows = list.data.filter((r) => show === "all" || requestView(r.status) === show), count = (v: RequestView) => list.data!.filter((r) => requestView(r.status) === v).length;
  const day = (d: string) => digits(readableDay(d.slice(0, 10), dhakaToday(), lang) || d.slice(0, 10), lang);
  const chosen = list.data.find((r) => r.id === id);
  return (
    <div className="space-y-4" lang={lang}>
      <div className="px-1"><Tabs<RequestView> label={t("shopRequests")} value={show} onChange={setShow} testId="request-filter" options={[{ value: "all", label: t("nsAll") }, { value: "new", label: t("nsNew"), count: count("new") }, { value: "check", label: t("nsCheck"), count: count("check") }, { value: "ok", label: t("nsOk") }, { value: "no", label: t("nsNo") }]} /></div>
      {!rows.length ? <Empty title={t("reqEmpty")}>{t("reqEmptyText")}</Empty> : (
        <Card>
          <ul className="divide-y divide-hairline">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setId(r.id)} data-testid="request" className="flex min-h-14 w-full flex-wrap items-center justify-between gap-2 py-3 text-left text-base">
                  <span className="min-w-0"><span className="block break-words font-medium text-ink">{r.shop_name}</span><span className="block text-ink-2">{[r.owner_name, r.phone ? digits(r.phone, lang) : t("nsNoPhone"), r.area ?? r.address].filter(Boolean).join(" · ")}</span><span className="block text-ink-2" data-testid="request-days">{[t("nsJoined", { day: day(r.created_at) }), r.last_login_at ? t("nsLogin", { day: day(r.last_login_at) }) : r.last_login_at === null && t("nsNeverIn"), r.last_order_day ? t("nsOrder", { day: day(r.last_order_day) }) : r.last_order_day === null && t("nsNoOrder"), r.salesman && t("nsMan", { name: r.salesman })].filter(Boolean).join(" · ")}</span></span>
                  <StatusPill status={r.dealer === null && isOpen(r) ? "problem" : APP_STATUS[r.status].status} label={r.dealer === null && isOpen(r) ? t("reqNone") : t(APP_STATUS[r.status].label)} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Sheet open={id != null} onOpenChange={(o) => { if (!o) setId(null); }} title={chosen?.shop_name ?? t("shopRequests")} testId="request-sheet">
        {id != null && <Detail key={id} id={id} lang={lang} company={company} onDone={(closed) => { list.reload(); if (closed) setId(null); }} />}
      </Sheet>
    </div>
  );
}
