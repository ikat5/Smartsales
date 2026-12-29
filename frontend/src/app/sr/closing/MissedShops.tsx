"use client";
import { useState } from "react";
import { Glyph } from "@/components/app/Glyph";
import { Btn, PhotoRow, Question } from "@/components/app/patterns";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { MISS_WHY, type MissAnswers } from "@/lib/srDay";

/** One reason for each shop that was not visited. The server moves those shops to the next route. */
export function MissedShops({ missed, answers, onChange }: { missed: { id: number; name: string }[]; answers: MissAnswers; onChange: (a: MissAnswers) => void }) {
  const { t, lang } = useLang();
  const [asking, setAsking] = useState<number | null>(null);
  const shop = missed.find((s) => s.id === asking), a = shop && answers[shop.id];
  return (
    <section className="space-y-2">
      <h2 className="ap-heading">{missed.length === 1 ? t("endWhyOne") : digits(t("endWhy", { n: missed.length }), lang)}</h2>
      <p className="ap-detail">{t("endNext")}</p>
      <ul>{missed.map((s) => { const x = answers[s.id]; return (
        <li key={s.id}><PhotoRow name={s.name} photo={{ name: s.name }} testId="missed-shop" onClick={() => setAsking(s.id)} fact={x ? t(`miss_${x.reason}`) + (x.note ? `: ${x.note}` : "") : undefined}
          right={<span className="ap-link">{t(x ? "endChange" : "endPick")}<Glyph name="down" size={16} /></span>} /></li>); })}</ul>
      <Drawer open={!!shop} onOpenChange={(o) => { if (!o) setAsking(null); }} showSwipeHandle>
        <DrawerContent lang={lang}>
          <DrawerHeader><DrawerTitle className="ap-heading">{shop?.name}</DrawerTitle></DrawerHeader>
          {shop && (
            <div className="space-y-3 overflow-y-auto px-5 pb-6">
              <Question label={shop.name} value={a?.reason ?? null} options={MISS_WHY.map((w) => ({ value: w, label: t(`miss_${w}`) }))}
                onChange={(w) => { onChange({ ...answers, [shop.id]: { reason: w, note: w === "other" ? a?.note ?? "" : "" } }); if (w !== "other") setAsking(null); }} />
              {a?.reason === "other" && <><label className="ap-note block"><span className="ap-detail block">{t("writeWhat")}</span><textarea rows={2} maxLength={300} data-testid="miss-note" value={a.note} onChange={(e) => onChange({ ...answers, [shop.id]: { reason: "other", note: e.target.value } })} /></label><Btn onClick={() => setAsking(null)} testId="miss-ok">{t("rtOk")}</Btn></>}
            </div>
          )}
        </DrawerContent>
      </Drawer>
    </section>
  );
}
