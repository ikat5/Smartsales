"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LangSwitch } from "@/components/kit/bottom-bar";
import { GateMark, Wordmark } from "@/components/kit/gate-mark";
import { PlacePicker, ShopFields } from "@/components/ShopForm";
import { PhotoPicker } from "@/components/ShopPhotos";
import { Button, Card, ErrorBox, Field, Loading, inputCls } from "@/components/ui";
import { api, session, signIn } from "@/lib/api";
import { setLang, useLang } from "@/lib/i18n";
import { homeFor } from "@/lib/nav";
import { digits } from "@/lib/order";
import { inPhoneApp } from "@/lib/phoneApp";
import { photoForm } from "@/lib/photo";
import { joinProblem, type ShopDetails, type Spot } from "@/lib/shop";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../sr/LoadFailed";

export default function JoinPage() {
  const { t, lang } = useLang();
  const router = useRouter();
  const site = useApi<{ company: string; shop_types: string[]; max_photos: number }>("/shops/join");
  const [f, setF] = useState<ShopDetails>({ shop_name: "", owner_name: "", phone: "", address: "", shop_type: "" });
  const [password, setPassword] = useState("");
  const [spot, setSpot] = useState<Spot | null>(null);
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const me = session.me();
    if (session.token() && me) router.replace(homeFor(me));
  }, [router]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const wrong = joinProblem(f, spot, password);
    if (wrong) return setProblem(t(wrong));
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<{ access_token: string }>("/shops/join", { method: "POST", json: { ...f, ...spot, password, device: inPhoneApp() } });
      await signIn(r.access_token);
    } catch (x) {
      setProblem((x as Error).message);
      return setBusy(false);
    }
    // The request is stored now: a photo that fails must not look like a failed sign-up.
    let lost = false;
    for (const p of photos) await api("/shops/me/photos", { method: "POST", body: photoForm("photo", [p]) }).catch(() => { lost = true; });
    router.replace(lost ? "/shop?photos=lost" : "/shop");
  }

  return (
    <div className="min-h-dvh bg-canvas text-base leading-relaxed" lang={lang}>
      <header className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3">
        <Link href="/" aria-label="Salesgate" className="flex min-h-12 items-center gap-2.5 text-ink"><GateMark className="h-7 w-7 shrink-0" /><Wordmark /></Link>
        <LangSwitch value={lang} onChange={setLang} label={t("language")} />
      </header>
      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-16">
        <h1 className="font-display text-3xl font-bold text-ink">{t("joinTitle")}</h1>
        {site.error ? <LoadFailed error={site.error} onRetry={site.reload} /> : !site.data ? <Loading what={t("loading")} /> : (
          <form onSubmit={send} noValidate className="space-y-4" data-testid="join-form">
            <p className="text-ink-2">{t("joinIntro", { company: site.data.company })}</p>
            <Card><ShopFields lang={lang} value={f} onChange={setF} types={site.data.shop_types} phone />
              <div className="mt-4">
                <Field label={t("fPassword")}>
                  <input className={`${inputCls} !min-h-12 !text-base`} type="password" name="password" autoComplete="new-password" minLength={10} maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
              </div>
            </Card>
            <Card><PlacePicker lang={lang} spot={spot} onChange={setSpot} address={f.address} onAddress={(address) => setF((v) => ({ ...v, address }))} /></Card>
            <Card title={t("photos")}>
              <p className="mb-3 text-ink-2">{digits(t("photosHelp", { n: site.data.max_photos }), lang)}</p>
              <PhotoPicker lang={lang} photos={photos} onChange={setPhotos} max={site.data.max_photos} />
            </Card>
            {problem && <ErrorBox error={problem} />}
            <div className="[&>button]:w-full"><Button type="submit" size="lg" loading={busy} testId="join-send">{t(busy ? "joinSending" : "joinSend")}</Button></div>
          </form>
        )}
        <p className="text-center"><Link href="/signin" className="inline-flex min-h-12 items-center text-ink underline underline-offset-4">{t("joinHave")}</Link></p>
      </main>
    </div>
  );
}
