"use client";
import { Icon, type IconName } from "@/components/Icon";
import { BarAction, BottomBar } from "@/components/kit/bottom-bar";
import { Button, Card, Loading, Notice } from "@/components/ui";
import { useLang, type Key } from "@/lib/i18n";
import { gateFor } from "@/lib/location";
import { digits } from "@/lib/order";
import { useLocationPermission } from "@/lib/useLocation";

// lock, permissions, location, allow: the same path on both phones
const STEP_ICONS: IconName[] = ["shield", "key", "route", "check"];
const ANDROID: Key[] = ["locAndroid1", "locAndroid2", "locAndroid3", "locAndroid4"];
const IPHONE: Key[] = ["locIphone1", "locIphone2", "locIphone3", "locIphone4"];

function Steps({ title, keys }: { title: Key; keys: Key[] }) {
  const { t, lang } = useLang();
  return (
    <section>
      <h3 className="font-semibold text-slate-900">{t(title)}</h3>
      <ol className="mt-2 space-y-2">
        {keys.map((k, i) => (
          <li key={k} className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><Icon name={STEP_ICONS[i]} /></span>
            <span><span className="font-semibold">{digits(String(i + 1), lang)}. </span>{t(k)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Shows its children only while the browser shares the location. Anything else is a blocking screen (plan decision 4). */
export function LocationGate({ children }: { children: React.ReactNode }) {
  const { perm, ask, recheck } = useLocationPermission();
  const { t } = useLang();
  const gate = gateFor(perm);
  if (gate === "open") return <>{children}</>;
  if (gate === "checking") return <Loading what={t("locChecking")} />;
  const asking = perm === "prompt";
  return (
    <div className="mx-auto max-w-md space-y-4 p-4" data-testid="location-gate">
      <Card title={asking ? t("locAskTitle") : t("locBlockedTitle")}>
        <p>{asking ? t("locAskText") : t("locBlockedText")}</p>
        {perm === "denied" && (
          <div className="mt-4 space-y-5">
            <Steps title="locOnAndroid" keys={ANDROID} />
            <Steps title="locOnIphone" keys={IPHONE} />
          </div>
        )}
        {perm === "unsupported" && <div className="mt-3"><Notice kind="warn">{t("locUnsupported")}</Notice></div>}
      </Card>
      {perm !== "unsupported" && (
        <BottomBar cover>
          <BarAction><Button size="lg" onClick={asking ? ask : recheck} testId="location-allow">{asking ? t("locAllow") : t("locRetry")}</Button></BarAction>
        </BottomBar>
      )}
    </div>
  );
}
