"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Btn, PhotoRow, Stepper } from "@/components/app/patterns";
import { ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
import { clock12 } from "@/lib/appLook";
import { useLang } from "@/lib/i18n";
import { countGiven, type Given } from "@/lib/morning";
import { digits } from "@/lib/order";
import { useApi } from "@/lib/useApi";

function Count({ g, onSaved }: { g: Given; onSaved: () => void }) {
  const { t, lang } = useLang();
  const [changed, setChanged] = useState<Record<number, number>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { lines, differs } = countGiven(g, changed);
  async function save() {
    if (differs && !note.trim()) return setProblem(t("moNeedNote"));
    setBusy(true);
    setProblem(null);
    try {
      await api(`/field/sr/morning/${g.id}/confirm`, { method: "POST", json: { lines, note: note.trim() || null } });
      toast.success(t(differs ? "moSentDiffers" : "moConfirmed"));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <section data-testid="morning-goods" className="space-y-3">
      <div><h2 className="ap-heading">{t("moCount")}</h2><p className="ap-detail">{digits(t("moCountText", { time: clock12(g.given_at) }), lang)}</p></div>
      <ul>{g.lines.map((l, i) => <li key={l.product_id}><PhotoRow name={l.name} fact={digits(t("moGave", { n: l.qty }), lang)} right={<Stepper product={l.name} qty={lines[i].qty} onChange={(n) => { setChanged({ ...changed, [l.product_id]: n }); setProblem(null); }} />} /></li>)}</ul>
      {differs && <label className="ap-note block"><span className="ap-detail block">{t("moWhat")}</span><textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="morning-note" /></label>}
      {problem && <ErrorBox error={problem} />}
      <Btn onClick={save} loading={busy} testId="morning-ok">{t(differs ? "moSendCount" : "moAll")}</Btn>
    </section>
  );
}

/** Goods the dealer gave that this salesman has not counted yet; nothing when there are none. */
export function MorningGoods({ onSaved }: { onSaved: () => void }) {
  const { data, error, reload } = useApi<Given[]>("/field/sr/morning");
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return data?.map((g) => <Count key={g.id} g={g} onSaved={() => { reload(); onSaved(); }} />);
}
