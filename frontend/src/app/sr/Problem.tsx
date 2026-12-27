"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Details, ErrorBox, Field, Select, inputCls } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { QUEUED, send } from "@/lib/outbox";

const WHAT = ["vehicle", "road", "accident", "other"] as const;

/** A broken vehicle or a closed road: the dealer sees it at once and can send somebody else. */
export function Problem() {
  const { t } = useLang();
  const [what, setWhat] = useState<(typeof WHAT)[number]>("vehicle");
  const [note, setNote] = useState("");
  const key = useRef(crypto.randomUUID()); // one report, however often it is sent
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function report() {
    if (what === "other" && !note.trim()) return setProblem(t("probNeed"));
    setBusy(true);
    setProblem(null);
    try {
      const r = await send("/field/sr/problem", { what, note: note.trim() || null, client_key: key.current }, { label: t("probTitle") });
      toast.success(t(r === QUEUED ? "offSaved" : "probSent"));
      setNote("");
      key.current = crypto.randomUUID();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <Details summary={t("probTitle")}>
      <div className="space-y-3" data-testid="problem-form">
        <Select label={t("probWhat")} value={what} onChange={setWhat} testId="problem-what" options={WHAT.map((w) => ({ value: w, label: t(`prob_${w}`) }))} />
        <Field label={t("returnNote")}><input className={inputCls} maxLength={500} value={note} data-testid="problem-note" onChange={(e) => setNote(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" onClick={report} loading={busy} testId="problem-send">{t("probSend")}</Button>
      </div>
    </Details>
  );
}
