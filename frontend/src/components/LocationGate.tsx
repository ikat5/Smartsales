"use client";
import { Button, Card, Loading, Notice } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { gateFor } from "@/lib/location";
import { useLocationPermission } from "@/lib/useLocation";

/** Shows its children only while the browser shares the location. Anything else is a blocking screen (plan decision 4). */
export function LocationGate({ children }: { children: React.ReactNode }) {
  const { perm, ask, recheck } = useLocationPermission();
  const { t } = useLang();
  const gate = gateFor(perm);
  if (gate === "open") return <>{children}</>;
  if (gate === "checking") return <Loading what={t("locChecking")} />;
  const asking = perm === "prompt";
  return (
    <div className="mx-auto max-w-md p-4" data-testid="location-gate">
      <Card title={asking ? t("locAskTitle") : t("locBlockedTitle")}>
        <p className="text-base">{asking ? t("locAskText") : t("locBlockedText")}</p>
        {perm === "denied" && (
          <div className="mt-3 space-y-2 text-sm">
            <Notice kind="warn">{t("locAndroid")}</Notice>
            <Notice>{t("locIphone")}</Notice>
          </div>
        )}
        {perm === "unsupported" && <Notice kind="warn">{t("locUnsupported")}</Notice>}
        {perm !== "unsupported" && (
          <div className="mt-4">
            <Button onClick={asking ? ask : recheck} testId="location-allow">
              {asking ? t("locAllow") : t("locRetry")}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
