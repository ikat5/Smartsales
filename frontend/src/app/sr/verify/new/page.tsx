"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ShopFields } from "@/components/ShopForm";
import { PhotoPicker } from "@/components/ShopPhotos";
import { Button, Card, ErrorBox, Field, Loading, Notice, Page, Toggle, inputCls } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { translate, useLang } from "@/lib/i18n";
import type { GeoProblem } from "@/lib/location";
import { digits } from "@/lib/order";
import { photoForm } from "@/lib/photo";
import { findPlace } from "@/lib/place";
import { joinProblem, optionLabel, type ShopDetails, type Spot } from "@/lib/shop";
import { useApi } from "@/lib/useApi";
import { getPosition } from "@/lib/useLocation";
import { LoadFailed } from "../../LoadFailed";

const MAX = 4; // the server's limit (MAX_PHOTOS in backend/app/shops/rules.py)

/** A shop whose owner has no smartphone. The salesman stands in it, so this is the visit too. */
export default function NewShopPage() {
  const { t, lang } = useLang();
  const router = useRouter();
  const site = useApi<{ checklist: string[]; shop_types: string[] }>("/shops/tasks");
  const [f, setF] = useState<ShopDetails>({ shop_name: "", owner_name: "", phone: "", address: "", shop_type: "" });
  const [answers, setAnswers] = useState<Record<string, "yes" | "no">>({});
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [noPhone, setNoPhone] = useState(false);
  const [alike, setAlike] = useState<string | null>(null); // a shop with a like name is near: asks for a second yes
  const [finding, setFinding] = useState(false);
  async function fromHere() {
    setFinding(true);
    setProblem(null);
    try {
      const { address } = await findPlace(await getPosition());
      if (address) setF((v) => ({ ...v, address }));
      else setProblem(t("placeOutside"));
    } catch (e) {
      setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : t("placeNoArea"));
    }
    setFinding(false);
  }
  if (site.error) return <LoadFailed error={site.error} onRetry={site.reload} />;
  if (!site.data) return <Loading what={t("regTitle")} />;
  const { checklist, shop_types } = site.data;
  async function save(is_new = false) {
    const wrong = joinProblem(f, {} as Spot, noPhone ? undefined : "x".repeat(10)); // no password here, and the place is taken when it is sent
    if (wrong) return setProblem(t(wrong));
    if (checklist.some((k) => !answers[k])) return setProblem(t("verifyNeedChecks"));
    if (!photos.length) return setProblem(t("verifyNeedPhoto"));
    setBusy(true);
    setProblem(null);
    try {
      const p = await getPosition();
      const body = photoForm("photos", photos);
      body.append("data", JSON.stringify({ ...f, phone: noPhone ? null : f.phone, is_new, lon: p.lon, lat: p.lat, accuracy_m: Math.round(p.accuracy), note: note.trim() || null, checklist: Object.fromEntries(checklist.map((k) => [k, answers[k] === "yes"])) }));
      await api("/shops/tasks/new", { method: "POST", body });
      toast.success(t("regSent"), { style: { fontSize: "1rem" } });
      router.push("/sr/verify");
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) setAlike(e.message);
      else setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : (e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Page title={t("regTitle")} back={{ href: "/sr/verify", label: t("verifyTab") }}>
      <p className="text-ink-2">{t("regText")}</p>
      <Card><ShopFields lang={lang} value={f} onChange={setF} types={shop_types} phone={!noPhone} />
        <label className="mt-3 flex min-h-12 items-center gap-3"><input type="checkbox" className="h-6 w-6 accent-ink" checked={noPhone} data-testid="no-phone" onChange={(e) => { setNoPhone(e.target.checked); setProblem(null); }} />{t("regNoPhone")}</label>
        <div className="mt-4"><Button kind="secondary" size="lg" onClick={fromHere} loading={finding} testId="address-here">{t("placeFill")}</Button></div>
      </Card>
      <Card>
        <div className="space-y-5">
          {checklist.map((k) => (
            <div key={k} className="space-y-2">
              <p className="text-ink">{optionLabel(lang, "check", k)}</p>
              <Toggle<"yes" | "no"> value={answers[k]} onChange={(v) => setAnswers({ ...answers, [k]: v })} label={optionLabel(lang, "check", k)} testId={`check-${k}`} options={[{ value: "yes", label: t("answerYes") }, { value: "no", label: t("answerNo") }]} />
            </div>
          ))}
        </div>
      </Card>
      <Card title={t("photos")}>
        <p className="mb-3 text-ink-2">{digits(t("photosHelp", { n: MAX }), lang)}</p>
        <PhotoPicker lang={lang} photos={photos} onChange={setPhotos} max={MAX} />
        <div className="mt-4"><Field label={t("verifyNote")}><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
      </Card>
      {problem && <ErrorBox error={problem} />}
      {alike && <Notice kind="warn"><p>{alike}</p><div className="mt-2"><Button size="lg" kind="secondary" onClick={() => { setAlike(null); void save(true); }} disabled={busy} testId="like-shop">{t("regLikeHere")}</Button></div></Notice>}
      <Button size="lg" onClick={() => save()} loading={busy} testId="register-send">{t(busy ? "joinSending" : "regSend")}</Button>
    </Page>
  );
}
