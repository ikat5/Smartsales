"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { PlaceMap } from "@/components/app/MapSheet";
import { StatusPill } from "@/components/kit/status-pill";
import { PhotoRow as Photos } from "@/components/ShopPhotos";
import { Button, Details, ErrorBox, Field, Notice, Select, inputCls } from "@/components/ui";
import { api, download } from "@/lib/api";
import { emTone, handOver, movable, type EmergencyDetail, type Emergency, type Held, type Transfer } from "@/lib/emergency";
import { stamp } from "@/lib/format";
import { en, translate, type Key, type Lang } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { mapLink } from "@/lib/shop";

const texts = (lang: Lang) => (k: Key, v?: Record<string, string | number>) => digits(translate(lang, k, v), lang);
const actionText = (action: string, to: string | null, lang: Lang) => (`ema_${action}` in en ? translate(lang, `ema_${action}` as Key, { name: to ?? "–" }) : action.replaceAll("_", " "));

export const EmStatus = ({ e, lang }: { e: Pick<Emergency, "status" | "paused">; lang: Lang }) => (
  <span className="inline-flex flex-wrap gap-2">
    <StatusPill status={emTone(e.status)} label={translate(lang, `ems_${e.status}`)} testId="em-status" />
    {e.paused && <StatusPill status="problem" label={translate(lang, "emPaused")} testId="em-paused" />}
  </span>
);

/** Goods and cash from one salesman to another. Nothing moves in the books until the other one has counted. */
export function HandOver({ held, team, from, path, lang, onDone }: { held: Held; team: { id: number; name: string }[]; from: string | null; path: string; lang: Lang; onDone: () => void }) {
  const t = texts(lang);
  const [to, setTo] = useState(team[0]?.id ?? 0);
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [cash, setCash] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  if (!held.goods.length && !held.cash) return null;
  async function save() {
    const what = handOver(held, typed, cash);
    if (typeof what === "string") return setProblem(t(what));
    setBusy(true);
    setProblem(null);
    try {
      await api(path, { method: "POST", json: { ...what, to_salesman_id: to, client_key: key.current } });
      key.current = crypto.randomUUID();
      setTyped({});
      setCash("");
      toast.success(t("emWaits", { name: team.find((m) => m.id === to)?.name ?? "" }));
      onDone();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <Details summary={t("emGiveGoods")}>
      {!team.length ? <p className="text-ink-2">{t("emNoTeam")}</p> : (
        <div className="space-y-3" data-testid="em-hand-over">
          {from && <p className="text-ink-2">{t("emHoldsText", { name: from })}</p>}
          <Select label={t("emTo")} value={to} onChange={setTo} testId="hand-to" options={team.map((m) => ({ value: m.id, label: m.name }))} />
          {held.goods.map((g) => <Field key={g.product_id} label={`${g.name} (${digits(String(g.qty), lang)})`}><input className={inputCls} inputMode="numeric" value={typed[g.product_id] ?? ""} data-testid="hand-qty" onChange={(e) => setTyped({ ...typed, [g.product_id]: e.target.value })} /></Field>)}
          {held.cash > 0 && <Field label={`${t("emCash")} (${money(held.cash, lang)})`}><input className={inputCls} inputMode="decimal" value={cash} data-testid="hand-cash" onChange={(e) => setCash(e.target.value)} /></Field>}
          {problem && <ErrorBox error={problem} />}
          <Button size="lg" onClick={save} loading={busy} testId="hand-save">{t("emGiveAsk")}</Button>
        </div>
      )}
    </Details>
  );
}

export const transferLines = (x: Transfer, lang: Lang) => [...x.lines.map((l) => `${l.name}: ${digits(String(l.qty), lang)}`), ...(x.cash ? [`${translate(lang, "emCash")}: ${money(x.cash, lang)}`] : [])];
export function Transfers({ rows, lang }: { rows: Transfer[]; lang: Lang }) {
  const t = texts(lang), word = { asked: "emWaits", confirmed: "emTook", refused: "emRefused" } as const;
  if (!rows.length) return null;
  return <ul className="space-y-2">{rows.map((x) => <li key={x.id} data-testid="transfer"><span className="font-medium text-ink">{t(word[x.status], { name: x.taker })}</span><span className="block text-ink-2">{transferLines(x, lang).join(", ")}{x.note && <span className="block break-words">{x.note}</span>}</span></li>)}</ul>;
}

function Act({ e, lang, onDone }: { e: EmergencyDetail; lang: Lang; onDone: () => void }) {
  const t = texts(lang);
  const left = movable(e);
  const [note, setNote] = useState("");
  const [off, setOff] = useState<number[]>([]); // shops that stay
  const [to, setTo] = useState(e.team[0]?.id ?? 0);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function run(what: string, path: string, json: Record<string, unknown>, needsNote: boolean) {
    if (needsNote && note.trim().length < 3) return setProblem(t("emNeedNote"));
    setBusy(what);
    setProblem(null);
    try {
      await api(`/trade/emergencies/${e.id}/${path}`, { method: "POST", json: { ...json, note: note.trim() || null } });
      setNote("");
      onDone();
    } catch (x) { setProblem((x as Error).message); }
    setBusy(null);
  }
  const act = (action: string, needsNote: boolean) => run(action, "act", { action }, needsNote);
  const button = (action: string, label: Key, needsNote: boolean, kind: "primary" | "secondary" | "danger" = "secondary") => <Button size="lg" kind={kind} onClick={() => act(action, needsNote)} disabled={!!busy} loading={busy === action} testId={`em-${action}`}>{t(label)}</Button>;
  const chosen = left.filter((s) => !off.includes(s.id)).map((s) => s.id);
  return (
    <section className="space-y-3" data-testid="em-act">
      <Field label={t("emWhat")}><textarea className={`${inputCls} !h-auto`} rows={2} maxLength={500} value={note} data-testid="em-word" onChange={(x) => setNote(x.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <div className="flex flex-wrap gap-2">
        {button("assist", "emAssist", true, "primary")}
        {button("contacted", "emContacted", false)}
        {e.paused ? button("resume", "emResumeNow", false) : button("pause", "emPauseNow", true)}
        {button("note", "emNoteAdd", true)}
        {button("resolve", "emResolve", true)}
      </div>
      {left.length > 0 && (
        <Details summary={`${t("emShops")}: ${digits(String(left.length), lang)}`}>
          <div className="space-y-3" data-testid="em-shops">
            <p className="text-ink-2">{t("emShopsText")}</p>
            <ul>{left.map((s) => <li key={s.id}><label className="flex min-h-12 items-center gap-3 text-ink"><input type="checkbox" className="h-5 w-5" checked={!off.includes(s.id)} onChange={() => setOff(off.includes(s.id) ? off.filter((i) => i !== s.id) : [...off, s.id])} /><span className="min-w-0 break-words">{s.name}{s.deliveries > 0 && <span className="text-ink-2">, {t("emDeliveries", { n: s.deliveries })}</span>}</span></label></li>)}</ul>
            {!e.team.length ? <p className="text-ink-2">{t("emNoTeam")}</p> : <>
              <Select label={t("emTo")} value={to} onChange={setTo} testId="em-to" options={e.team.map((m) => ({ value: m.id, label: t("emManShops", { name: m.name, n: m.shops }) }))} />
              <Button size="lg" disabled={!chosen.length || !!busy} loading={busy === "reassign"} testId="em-reassign" onClick={() => run("reassign", "reassign", { to_salesman_id: to, shop_ids: chosen }, true)}>{t("emGiveShops")}</Button>
            </>}
          </div>
        </Details>
      )}
    </section>
  );
}

/** One emergency for the dealer and the company: what was said, what was done, and what can be done now. */
export function EmergencyView({ e, lang, readOnly, onDone }: { e: EmergencyDetail; lang: Lang; readOnly?: boolean; onDone: () => void }) {
  const t = texts(lang), base = `/trade/emergencies/${e.id}/files`;
  const place = e.lon != null && e.lat != null ? { lon: e.lon, lat: e.lat } : null, open = e.status !== "resolved" && !readOnly;
  return (
    <div className="space-y-5 text-base leading-relaxed" data-testid="emergency">
      <EmStatus e={e} lang={lang} />
      <div>
        <p className="font-semibold text-ink">{t(`emt_${e.type}`)}, {digits(stamp(e.reported_at, lang), lang)}</p>
        {e.note && <p className="break-words text-ink">{e.note}</p>}
        <p className="text-ink-2">{[e.market, e.can_continue != null && t(e.can_continue ? "emCanYes" : "emCanNo"), e.needs !== "none" && t("emNeedsIs", { what: t(`emn_${e.needs}`) })].filter(Boolean).join(" · ")}</p>
        {e.response_min != null && <p className="text-ink-2" data-testid="em-times">{e.resolution_min != null ? t("emTimes", { a: e.response_min, b: e.resolution_min }) : t("emAnswered", { a: e.response_min })}</p>}
        {e.end_status && <p className="text-ink-2">{t(`emEnd_${e.end_status}` as Key)}</p>}
        {e.resolution && <p className="break-words text-ink">{e.resolution}</p>}
      </div>
      <p className="flex flex-wrap gap-x-5">
        {e.phone && <a className="inline-flex min-h-12 items-center underline" href={`tel:${e.phone}`}>{t("call")}: {e.salesman}</a>}
        {place && <a className="inline-flex min-h-12 items-center underline" href={mapLink(place)} target="_blank" rel="noreferrer">{t("verifyMap")}</a>}
      </p>
      {place ? <PlaceMap place={place} me={null} label={t("map")} className="h-48" /> : <Notice kind="warn">{t("emPlaceUnknown")}</Notice>}
      <Photos base={base} photos={e.photos.filter((p) => p.type.startsWith("image/"))} lang={lang} />
      {e.photos.filter((p) => p.type.startsWith("video/")).map((p) => <Button key={p.id} kind="secondary" size="lg" onClick={() => void download(`${base}/${p.id}`, `emergency-${e.id}.${p.type.split("/")[1]}`).catch((x: Error) => toast.error(x.message))}>{t("emVideo")}</Button>)}
      <p className="text-ink-2">{t("emHint")}</p>
      {open && <Act e={e} lang={lang} onDone={onDone} />}
      {open && <HandOver held={e.holds} team={e.team} from={e.salesman} path={`/trade/emergencies/${e.id}/transfers`} lang={lang} onDone={onDone} />}
      <Transfers rows={e.transfers} lang={lang} />
      {e.shops.length > 0 && <Details summary={`${t("shops")}: ${digits(String(e.shops.length), lang)}`}><ul className="space-y-2">{e.shops.map((s) => <li key={s.id} data-testid="em-shop"><span className="text-ink">{s.name}</span><span className="block text-ink-2">{[s.visited ? t("emVisited") : s.salesman && t("emWith", { name: s.salesman }), s.deliveries > 0 && t("emDeliveries", { n: s.deliveries })].filter(Boolean).join(" · ")}</span></li>)}</ul></Details>}
      <section>
        <h3 className="font-semibold text-ink">{t("emHistory")}</h3>
        <ol className="mt-2 space-y-2" data-testid="em-history">{e.events.map((x, i) => <li key={i} className="text-ink-2"><span className="text-ink">{actionText(x.action, x.to, lang)}</span>, {digits(stamp(x.at, lang), lang)}{x.by && `, ${x.by}`}{x.note && <span className="block break-words">{x.note}</span>}</li>)}</ol>
      </section>
    </div>
  );
}
export { actionText };
