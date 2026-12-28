"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Glyph } from "@/components/app/Glyph";
import { AppBar, Btn, Foot, PhotoRow, Question, Ring } from "@/components/app/patterns";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { ErrorBox, Loading } from "@/components/ui";
import { useLang, type Key } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { QUEUED, send } from "@/lib/outbox";
import { MISS_WHY, endPayload, endProblem, type DayEnd, type MissAnswers } from "@/lib/srDay";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

/** The end of the salesman's day: one reason for each shop that was missed. The server moves those shops to the next route. */
export default function DayEndPage() {
  const { t, lang } = useLang();
  const { data: d, error, reload } = useApi<DayEnd>("/field/sr/day-end");
  const [answers, setAnswers] = useState<MissAnswers>({});
  const [asking, setAsking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false); // waits on the phone
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { // the round bar of the phone's top follows the dark green head
    document.documentElement.classList.add("ap-dark");
    return () => document.documentElement.classList.remove("ap-dark");
  }, []);
  if (error) return <LoadFailed error={error} onRetry={reload} />;
  if (!d) return <Loading what={t("endTitle")} />;
  const pct = d.planned ? Math.round((100 * d.visited) / d.planned) : 0, over = !!d.ended || sent;
  const shop = d.missed.find((s) => s.id === asking);
  async function finish() {
    const wrong = endProblem(d!, answers);
    if (wrong) return setProblem(t(wrong.key, { shop: wrong.shop }));
    setBusy(true);
    setProblem(null);
    try {
      const r = await send<DayEnd>("/field/sr/day-end", endPayload(answers), { label: t("finishDay") });
      toast.success(t(r === QUEUED ? "offSaved" : "endDone"));
      if (r === QUEUED) setSent(true); else reload();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  const why = (s: DayEnd["missed"][number]) => { const a = answers[s.id], r = over ? s.reason ?? a?.reason : a?.reason; return r ? t(`miss_${r}` as Key) + (a?.note ? `: ${a.note}` : "") : t("endPick"); };
  return (
    <div className="ap-dark">
      <div className="ap-head !px-0 !pt-0">
        <AppBar title={t("endTitle")} back="/sr/shops" />
        <div className="mx-auto flex max-w-[600px] items-center gap-5 px-6 pb-2 pt-2">
          <Ring done={d.visited} all={d.planned} size={116} color="var(--sun-500)" track="var(--ring-track)"><span className="ap-stat">{digits(`${pct}%`, lang)}</span></Ring>
          <div className="min-w-0"><h2 className="ap-stat" data-testid="end-count">{digits(t("endOf", { done: d.visited, n: d.planned }), lang)}</h2><p className="ap-text opacity-85">{t("endSold", { amount: money(d.sold, lang) })}</p>{d.collected > 0 && <p className="ap-text opacity-85">{t("endTook", { amount: money(d.collected, lang) })}</p>}</div>
        </div>
      </div>
      <div className="ap-sheet"><div className="mx-auto max-w-[600px] space-y-4 pb-52">
        <h2 className="ap-heading">{!d.missed.length ? t("endAll") : d.missed.length === 1 ? t("endWhyOne") : digits(t("endWhy", { n: d.missed.length }), lang)}</h2>
        {d.missed.length > 0 && <ul>{d.missed.map((s) => (
          <li key={s.id}><PhotoRow name={s.name} photo={{ name: s.name, path: s.picture }} fact={why(s)} testId="missed-shop" onClick={over ? undefined : () => setAsking(s.id)}
            right={over ? undefined : <span className="ap-link">{t(answers[s.id] ? "endChange" : "endPick")}<Glyph name="down" size={16} /></span>} /></li>
        ))}</ul>}
        {d.missed.length > 0 && <div className="ap-block"><Glyph name="calendar" size={28} /><div><p className="ap-name">{t("endNext")}</p><p className="ap-detail">{t("endNextText")}</p></div></div>}
        {over && <p className="ap-text" role="status" data-testid="day-ended">{t(sent ? "offSaved" : d.ended?.ended_by === "server" ? "endByServer" : "endDone")}</p>}
        {problem && <ErrorBox error={problem} />}
      </div></div>
      <Foot>{over ? <Btn icon="box" href="/sr/closing">{t("goGoods")}</Btn> : <Btn onClick={finish} loading={busy} testId="day-end">{t("finishDay")}</Btn>}</Foot>
      <Drawer open={!!shop} onOpenChange={(o) => { if (!o) setAsking(null); }} showSwipeHandle>
        <DrawerContent lang={lang}>
          <DrawerHeader><DrawerTitle className="ap-heading">{shop?.name}</DrawerTitle></DrawerHeader>
          {shop && (
            <div className="space-y-3 overflow-y-auto px-5 pb-6">
              <Question label={shop.name} value={answers[shop.id]?.reason ?? null} options={MISS_WHY.map((w) => ({ value: w, label: t(`miss_${w}`) }))}
                onChange={(w) => { setAnswers({ ...answers, [shop.id]: { reason: w, note: w === "other" ? answers[shop.id]?.note ?? "" : "" } }); setProblem(null); if (w !== "other") setAsking(null); }} />
              {answers[shop.id]?.reason === "other" && <><label className="ap-note block"><span className="ap-detail block">{t("writeWhat")}</span><textarea rows={2} maxLength={300} data-testid="miss-note" value={answers[shop.id].note} onChange={(e) => setAnswers({ ...answers, [shop.id]: { reason: "other", note: e.target.value } })} /></label><Btn onClick={() => setAsking(null)} testId="miss-ok">{t("rtOk")}</Btn></>}
            </div>
          )}
        </DrawerContent>
      </Drawer>
    </div>
  );
}
