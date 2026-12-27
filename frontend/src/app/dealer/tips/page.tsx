"use client";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { PhotoRow } from "@/components/app/patterns";
import { ErrorBox, Loading } from "@/components/ui";
import { useLang, type Key } from "@/lib/i18n";
import type { Tips } from "@/lib/morning";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

/** Suggestions with the reason in one line. A tap opens the shop; nothing changes by itself. */
export default function TipsPage() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<Tips>("/trade/dealer/tips");
  const say = (k: Key, v: Record<string, string | number>) => digits(t(k, v), lang);
  return (
    <AppPage title={t("tipTitle")} back="/dealer" ready={!!data || !!error}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("tipTitle")} /> : (
        <>
          <p className="ap-detail">{t("tipText")}</p>
          <section><h2 className="ap-heading">{t("tipLate")}</h2>
            {!data.late.length ? <p className="ap-text text-ink-2">{t("tipNone")}</p> : <ul>{data.late.map((s) => <li key={s.id}><PhotoRow testId="tip-late" href={`/dealer/account?shop=${s.id}`} name={s.name} photo={{ name: s.name }}
              fact={s.broken ? say("tipBroken", { n: s.broken, all: s.promises }) : say("tipOld", { n: s.oldest_days })} right={<b className="ap-name shrink-0">{money(s.owed, lang)}</b>} /></li>)}</ul>}
          </section>
          <section><h2 className="ap-heading">{t("tipOut")}</h2>
            {!data.out.length ? <p className="ap-text text-ink-2">{t("tipNone")}</p> : <ul>{data.out.map((s) => <li key={s.id}><PhotoRow testId="tip-out" href={`/dealer/account/order?shop=${s.id}`} name={s.name} photo={{ name: s.name }}
              fact={<>{say("tipGap", { product: s.products[0].name, gap: s.products[0].gap_days, since: s.products[0].since_days })}{s.products.length > 1 && <span className="block">{say("tipMore", { n: s.products.length - 1 })}</span>}</>} right={<Glyph name="right" size={18} />} /></li>)}</ul>}
          </section>
        </>)}
    </AppPage>
  );
}
