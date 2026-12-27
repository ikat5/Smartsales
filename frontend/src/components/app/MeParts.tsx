"use client";
import Link from "next/link";
import { setLang, useLang, type Lang } from "@/lib/i18n";
import { setThemeChoice, useTheme } from "@/lib/theme";
import { NewsBell } from "../NewsBell";
import { signOut } from "../Shell";
import type { AppRole } from "./AppContext";
import { Glyph, type GlyphName } from "./Glyph";
import { Segments, Switch } from "./patterns";

export function MenuRow({ icon, label, href, right, testId }: { icon: GlyphName; label: string; href: string; right?: React.ReactNode; testId?: string }) {
  return <Link href={href} className="ap-row" data-testid={testId}><Glyph name={icon} /><span className="min-w-0 flex-1 break-words">{label}</span>{right ?? <Glyph name="right" size={18} />}</Link>;
}

/** What every app has on its last page: news, language, dark screen, sign out. */
export function Settings({ role }: { role: AppRole }) {
  const { t, lang } = useLang();
  const dark = useTheme() === "dark";
  return (
    <section>
      <h2 className="ap-heading">{t("meSettings")}</h2>
      <div className="ap-row"><Glyph name="bell" /><span className="flex-1">{t("news")}</span><NewsBell role={role} /></div>
      <div className="py-2"><Segments<Lang> label={t("language")} testId="language" value={lang} onChange={setLang} options={[{ value: "bn", label: "বাংলা" }, { value: "en", label: "English" }]} /></div>
      <div className="ap-row"><span className="flex-1">{t("meTheme")}</span><Switch on={dark} label={t("meTheme")} onChange={(on) => setThemeChoice(on ? "dark" : "light")} /></div>
      <button type="button" className="ap-row text-problem-700" onClick={signOut} data-testid="sign-out">{t("signOut")}</button>
    </section>
  );
}
