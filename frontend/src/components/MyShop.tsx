"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Settings } from "@/components/app/MeParts";
import { StatusPill } from "@/components/kit/status-pill";
import { PlacePicker, ShopFields } from "@/components/ShopForm";
import { AddPhoto, PhotoRow } from "@/components/ShopPhotos";
import { Button, Card, ErrorBox, Field, Loading, Notice, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits } from "@/lib/order";
import { photoForm } from "@/lib/photo";
import { APP_STATUS, eventKey, joinProblem, optionLabel, type MyShop, type ShopDetails, type Spot } from "@/lib/shop";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "@/app/sr/LoadFailed";

function Correction({ shop, types, onSaved, onCancel }: { shop: MyShop; types: string[]; onSaved: () => void; onCancel: () => void }) {
  const { t, lang } = useLang();
  const { shop_name, owner_name, phone, address, shop_type, lon, lat, accuracy_m, location_source } = shop;
  const [f, setF] = useState<ShopDetails>({ shop_name, owner_name, phone, address, shop_type });
  const [spot, setSpot] = useState<Spot>({ lon, lat, accuracy_m, location_source });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function send() {
    const wrong = joinProblem(f, spot);
    if (wrong) return setProblem(t(wrong));
    setBusy(true);
    setProblem(null);
    try {
      await api("/shops/me", { method: "PUT", json: { ...f, ...spot, message: message.trim() || null } });
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Card title={t("correct")}>
      <div className="space-y-4" data-testid="correction">
        <ShopFields lang={lang} value={f} onChange={setF} types={types} />
        <PlacePicker lang={lang} spot={spot} onChange={setSpot} address={f.address} onAddress={(a) => setF((v) => ({ ...v, address: a }))} />
        <Field label={t("fMessage")}><input className={inputCls} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={send} loading={busy} testId="send-again">{t(busy ? "joinSending" : "sendAgain")}</Button>
          <Button size="lg" kind="secondary" onClick={onCancel} disabled={busy}>{t("cancelForm")}</Button>
        </div>
      </div>
    </Card>
  );
}

type Near = { id: number; name: string; distance_m: number };
/** The shop is in the company's list already. Picking it gives nothing: the dealer must find out first. */
function Claim({ shop, onSaved }: { shop: MyShop; onSaved: () => void }) {
  const { t, lang } = useLang();
  const [find, setFind] = useState(false);
  const near = useApi<Near[]>(find ? "/shops/me/claimable" : null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function pick(shop_id: number | null) {
    setBusy(true);
    setProblem(null);
    try { await api("/shops/me/claim", { method: "PUT", json: { shop_id } }); setFind(false); onSaved(); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <Card title={shop.claim_shop ? undefined : t("clmTitle")}>
      <div className="space-y-3" data-testid="claim">
        {shop.claim_shop ? <><p className="text-ink">{t("clmWaits", { shop: shop.claim_shop })}</p><Button size="lg" kind="secondary" onClick={() => pick(null)} loading={busy} testId="claim-drop">{t("clmDrop")}</Button></> : <>
          <p className="text-ink-2">{t("clmText")}</p>
          {!find ? <Button size="lg" kind="secondary" onClick={() => setFind(true)} testId="claim-find">{t("clmFind")}</Button>
            : near.error ? <ErrorBox error={near.error} onRetry={near.reload} /> : !near.data ? <Loading what={t("clmFind")} /> : !near.data.length ? <p className="text-ink">{t("clmNone")}</p>
            : <ul className="divide-y divide-hairline">{near.data.map((s) => <li key={s.id} className="flex min-h-14 items-center justify-between gap-3 py-2"><span className="min-w-0 break-words text-ink">{s.name}, {digits(t("wayM", { m: s.distance_m }), lang)}</span><Button size="lg" kind="secondary" disabled={busy} onClick={() => pick(s.id)} testId="claim-pick">{t("clmMine")}</Button></li>)}</ul>}
        </>}
        {problem && <ErrorBox error={problem} />}
      </div>
    </Card>
  );
}

/** The state of the sign-up, the details of the shop, its photos and the settings. */
export function MyShop() {
  const { t, lang } = useLang();
  const q = useSearchParams();
  const shop = useApi<MyShop>("/shops/me");
  const site = useApi<{ shop_types: string[]; max_photos: number }>("/shops/join");
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (shop.error) return <LoadFailed error={shop.error} onRetry={shop.reload} />;
  if (!shop.data) return <Loading what={t("myShop")} />;
  const d = shop.data, s = APP_STATUS[d.status];
  const reason = [...d.timeline].reverse().find((e) => e.reason && (e.kind === "rejected" || e.kind === "revisit"))?.reason;
  async function photo(run: Promise<unknown>) {
    setProblem(null);
    await run.catch((e: Error) => setProblem(e.message));
    shop.reload();
  }
  return (
    <Page title={d.shop_name}>
      {q.get("photos") === "lost" && d.editable && <Notice kind="warn">{t("photosFailed")}</Notice>}
      <Card>
        <StatusPill status={s.status} label={t(s.label)} testId="shop-status" />
        <p className="mt-3 text-ink">{t(s.text, { day: d.due_day ? readableDay(d.due_day, dhakaToday(), lang) || digits(d.due_day, lang) : "–" })}</p>
        {d.status === "rejected" && reason && <p className="mt-3 rounded-xl bg-problem-50 p-3 text-ink" data-testid="reject-reason">{reason}</p>}
        {d.editable && !editing && <div className="mt-4"><Button size="lg" kind={d.status === "rejected" ? "primary" : "secondary"} onClick={() => setEditing(true)} testId="correct">{t("correct")}</Button></div>}
      </Card>
      {editing && d.editable && site.data && <Correction shop={d} types={site.data.shop_types} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); shop.reload(); }} />}
      {editing && site.error && <LoadFailed error={site.error} onRetry={site.reload} />}
      {d.status !== "approved" && d.claim_shop_id !== undefined && <Claim shop={d} onSaved={shop.reload} />}
      <Card title={t("photos")}>
        <div className="space-y-4">
          <PhotoRow base="/shops/me/photos" photos={d.photos} lang={lang} onRemove={d.editable ? (id) => void photo(api(`/shops/me/photos/${id}`, { method: "DELETE" })) : undefined} />
          {d.editable && <AddPhoto lang={lang} disabled={d.photos.length >= (site.data?.max_photos ?? 0)} onAdd={(b) => photo(api("/shops/me/photos", { method: "POST", body: photoForm("photo", [b]) }))} />}
          {problem && <ErrorBox error={problem} />}
        </div>
      </Card>
      <Card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2" data-testid="shop-details">
          {([["fOwner", d.owner_name], ["fMobile", digits(d.phone, lang)], ["fType", optionLabel(lang, "type", d.shop_type)], ["address", d.address], ["area", d.area], ["roleDealer", d.dealer], ["shMan", d.salesman]] as const).map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-ink-2">{t(k)}</dt><dd className="min-w-0 break-words text-ink">{v ?? "–"}</dd></div>
          ))}
        </dl>
      </Card>
      <Card title={t("appHistory")}>
        <ol className="space-y-3" data-testid="shop-timeline">
          {d.timeline.map((e, i) => {
            const k = eventKey(e.kind);
            return (
              <li key={i}>
                <div className="font-medium text-ink">{k ? t(k) : e.kind}</div>
                <time className="text-ink-2">{digits(stamp(e.ts, lang), lang)}</time>
                {e.reason && <p className="break-words text-ink-2">{e.reason}</p>}
              </li>
            );
          })}
        </ol>
      </Card>
      <Settings role="shop" />
    </Page>
  );
}

