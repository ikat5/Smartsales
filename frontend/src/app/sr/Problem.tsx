"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Btn, Question } from "@/components/app/patterns";
import { PhotoPicker } from "@/components/ShopPhotos";
import { ErrorBox, Field, Select, inputCls } from "@/components/ui";
import { asText, NEEDS, reportProblem, TYPES, type EmType, type Needs } from "@/lib/emergency";
import { useLang } from "@/lib/i18n";
import { QUEUED, send } from "@/lib/outbox";
import { getPosition } from "@/lib/useLocation";

/** The salesman cannot go on, or only with trouble. The place comes from the phone; without internet the report waits here with its time. */
export function Problem({ onSent }: { onSent: () => void }) {
  const { t, lang } = useLang();
  const [type, setType] = useState<EmType>("breakdown");
  const [note, setNote] = useState("");
  const [can, setCan] = useState<"yes" | "no">("no");
  const [needs, setNeeds] = useState<Needs>("none");
  const [photos, setPhotos] = useState<Blob[]>([]);
  const key = useRef(crypto.randomUUID()); // one report, however often it is sent
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function report() {
    const wrong = reportProblem(type, note);
    if (wrong) return setProblem(t(wrong));
    setBusy(true);
    setProblem(null);
    try {
      const at = new Date().toISOString();
      const here = await getPosition().then((p) => ({ lon: p.lon, lat: p.lat, accuracy: p.accuracy, phone_at: at }), () => null); // no GPS must not stop the report
      if (!here) toast(t("emNoPlace"));
      const r = await send("/field/sr/emergencies", { type, note: note.trim() || null, can_continue: can === "yes", needs, here, photos: await Promise.all(photos.map(asText)), client_key: key.current }, { label: t("emTitle") });
      toast.success(t(r === QUEUED ? "offSaved" : "probSent"));
      setNote("");
      setPhotos([]);
      key.current = crypto.randomUUID();
      onSent();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <section className="space-y-4" data-testid="problem-form">
      <Select label={t("probWhat")} value={type} onChange={setType} testId="problem-what" options={TYPES.map((w) => ({ value: w, label: t(`emt_${w}`) }))} />
      <Field label={t("returnNote")}><input className={inputCls} maxLength={500} value={note} data-testid="problem-note" onChange={(e) => setNote(e.target.value)} /></Field>
      <div><h2 className="ap-name">{t("emCan")}</h2><Question label={t("emCan")} value={can} onChange={setCan} options={[{ value: "yes", label: t("answerYes") }, { value: "no", label: t("answerNo") }]} /></div>
      <Select label={t("emNeeds")} value={needs} onChange={setNeeds} testId="problem-needs" options={NEEDS.map((n) => ({ value: n, label: t(`emn_${n}`) }))} />
      <div className="space-y-2"><h2 className="ap-name">{t("emPhotos")}</h2><PhotoPicker lang={lang} photos={photos} onChange={setPhotos} max={2} /></div>
      {problem && <ErrorBox error={problem} />}
      <Btn onClick={report} loading={busy} testId="problem-send">{t("probSend")}</Btn>
    </section>
  );
}
