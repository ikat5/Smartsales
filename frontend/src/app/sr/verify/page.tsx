"use client";
import { useState } from "react";
import { toast } from "sonner";
import { StatusPill } from "@/components/kit/status-pill";
import { PhotoPicker, PhotoRow } from "@/components/ShopPhotos";
import { Button, Card, Empty, ErrorBox, Field, LinkButton, Loading, Page, Toggle, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { translate, useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import type { GeoProblem } from "@/lib/location";
import { digits } from "@/lib/order";
import { photoForm } from "@/lib/photo";
import { mapLink, optionLabel, type Photo } from "@/lib/shop";
import { useApi } from "@/lib/useApi";
import { getPosition } from "@/lib/useLocation";
import { LoadFailed } from "../LoadFailed";

type Task = { id: number; shop_name: string; owner_name: string; phone: string | null; address: string; shop_type: string; lon: number; lat: number; due_day: string; late: boolean; photos: Photo[]; area: string | null };
type Tasks = { checklist: string[]; tasks: Task[] };
const MAX = 4; // the server's limit (MAX_PHOTOS in backend/app/shops/rules.py)

function Visit({ task, checklist, onSent }: { task: Task; checklist: string[]; onSent: () => void }) {
  const { t, lang } = useLang();
  const [answers, setAnswers] = useState<Record<string, "yes" | "no">>({});
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function send() {
    if (checklist.some((k) => !answers[k])) return setProblem(t("verifyNeedChecks"));
    if (!photos.length) return setProblem(t("verifyNeedPhoto"));
    setBusy(true);
    setProblem(null);
    try {
      const p = await getPosition(); // where the salesman stands when the visit is sent
      const body = photoForm("photos", photos);
      body.append("data", JSON.stringify({ lon: p.lon, lat: p.lat, accuracy_m: Math.round(p.accuracy), note: note.trim() || null, checklist: Object.fromEntries(checklist.map((k) => [k, answers[k] === "yes"])) }));
      await api(`/shops/tasks/${task.id}/visit`, { method: "POST", body });
      toast.success(t("verifySent"), { style: { fontSize: "1rem" } });
      onSent();
    } catch (e) {
      setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : (e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="mt-4 space-y-5 border-t border-hairline pt-4" data-testid="visit-form">
      {checklist.map((k) => (
        <div key={k} className="space-y-2">
          <p className="text-ink">{optionLabel(lang, "check", k)}</p>
          <Toggle<"yes" | "no"> value={answers[k]} onChange={(v) => setAnswers({ ...answers, [k]: v })} label={optionLabel(lang, "check", k)} testId={`check-${k}`} options={[{ value: "yes", label: t("answerYes") }, { value: "no", label: t("answerNo") }]} />
        </div>
      ))}
      <p className="text-ink-2">{digits(t("photosHelp", { n: MAX }), lang)}</p>
      <PhotoPicker lang={lang} photos={photos} onChange={setPhotos} max={MAX} />
      <Field label={t("verifyNote")}><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <Button size="lg" onClick={send} loading={busy} testId="visit-send">{t(busy ? "joinSending" : "verifySend")}</Button>
    </div>
  );
}

export default function VerifyPage() {
  const { t, lang } = useLang();
  const req = useApi<Tasks>("/shops/tasks");
  const [open, setOpen] = useState<number | null>(null);
  if (req.error) return <LoadFailed error={req.error} onRetry={req.reload} />;
  if (!req.data) return <Loading what={t("verifyTab")} />;
  const { tasks, checklist } = req.data;
  if (!tasks.length) return <Page title={t("verifyTab")}><Empty title={t("verifyEmpty")} action={<LinkButton href="/sr/verify/new" size="lg">{t("regTitle")}</LinkButton>}>{t("verifyEmptyText")}</Empty></Page>;
  return (
    <Page title={t("verifyTab")}>
      <LinkButton href="/sr/verify/new" kind="secondary" size="lg">{t("regTitle")}</LinkButton>
      {tasks.map((x) => (
        <Card key={x.id} title={x.shop_name}>
          <div className="space-y-3" data-testid="task">
            <StatusPill status={x.late ? "problem" : "watch"} label={x.late ? t("verifyLate") : t("verifyDue", { day: readableDay(x.due_day, dhakaToday(), lang) || digits(x.due_day, lang) })} />
            <p className="break-words text-ink">{[x.owner_name, optionLabel(lang, "type", x.shop_type), x.address, x.area].filter(Boolean).join(" · ")}</p>
            <p className="flex flex-wrap gap-x-5">
              {x.phone ? <a className="inline-flex min-h-12 items-center underline" href={`tel:${x.phone}`}>{digits(x.phone, lang)}</a> : <span className="inline-flex min-h-12 items-center text-ink-2">{t("nsNoPhone")}</span>}
              <a className="inline-flex min-h-12 items-center underline" href={mapLink(x)} target="_blank" rel="noreferrer">{t("verifyMap")}</a>
            </p>
            <PhotoRow base={`/shops/applications/${x.id}/photos`} photos={x.photos} lang={lang} />
            {open === x.id ? <Visit task={x} checklist={checklist} onSent={() => { setOpen(null); req.reload(); }} /> : <Button size="lg" onClick={() => setOpen(x.id)} testId="visit-start">{t("verifyStart")}</Button>}
          </div>
        </Card>
      ))}
    </Page>
  );
}
