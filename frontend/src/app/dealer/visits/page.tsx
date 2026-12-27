"use client";
import { useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Btn, PhotoRow } from "@/components/app/patterns";
import { Glyph } from "@/components/app/Glyph";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { Empty, ErrorBox, Loading } from "@/components/ui";
import { api } from "@/lib/api";
import type { Doubtful } from "@/lib/dealerApp";
import { stamp } from "@/lib/format";
import { useLang, type Key } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { useApi } from "@/lib/useApi";

/** Visits the server could not prove. The dealer decides; the first verdict stays written next to the decision. */
export default function DealerVisitsPage() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<Doubtful[]>("/trade/dealer/visits/doubtful");
  const [open, setOpen] = useState<Doubtful | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function decide(approve: boolean) {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/visits/${open!.id}/decide`, { method: "POST", json: { approve, note: note.trim() || null } });
      toast.success(t("dvDone"));
      setOpen(null);
      reload();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  const why = (v: Doubtful) => t(`dv_${v.verdict_why ?? "none"}` as Key);
  return (
    <AppPage title={t("dvTitle")} back="/dealer" ready={!!data || !!error}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("dvTitle")} /> : !data.length ? <Empty title={t("dvNone")} />
        : <ul>{data.map((v) => <li key={v.id}><PhotoRow testId="doubtful" name={v.shop} photo={{ name: v.shop }} onClick={() => { setNote(""); setProblem(null); setOpen(v); }} fact={<>{v.salesman}, {digits(stamp(v.visit_ts, lang), lang)}<span className="block text-watch-700">{why(v)}</span></>} right={<Glyph name="right" size={18} />} /></li>)}</ul>}
      <Drawer open={!!open} onOpenChange={(o) => { if (!o) setOpen(null); }} showSwipeHandle>
        <DrawerContent lang={lang}><DrawerHeader><DrawerTitle className="ap-heading">{open?.shop}</DrawerTitle></DrawerHeader>
          {open && <div className="space-y-3 px-5 pb-6">
            <p className="ap-text">{why(open)}</p>
            {open.distance_m !== null && <p className="ap-detail">{digits(t("dvStart", { m: Math.round(open.distance_m) }), lang)}{open.end_distance_m !== null && `, ${digits(t("dvEnd", { m: Math.round(open.end_distance_m) }), lang)}`}</p>}
            {open.has_order && <p className="ap-detail">{t("dvOrder")}</p>}
            {open.comment && <p className="ap-text">{open.comment}</p>}
            <label className="ap-note block"><span className="ap-detail block">{t("dvNote")}</span><textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} data-testid="decide-note" /></label>
            {problem && <ErrorBox error={problem} />}
            <Btn onClick={() => void decide(true)} disabled={busy} testId="visit-approve">{t("dvYes")}</Btn>
            <Btn kind="bad" onClick={() => void decide(false)} disabled={busy || note.trim().length < 3} testId="visit-refuse">{t("dvNo")}</Btn>
          </div>}
        </DrawerContent>
      </Drawer>
    </AppPage>
  );
}
