"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Empty, ErrorBox, Loading, Page } from "@/components/ui";
import { inPhoneApp } from "@/lib/phoneApp";
import { api } from "@/lib/api";
import { translate, useLang } from "@/lib/i18n";
import type { GeoProblem } from "@/lib/location";
import { digits, shopStatusKey, type Plan } from "@/lib/order";
import type { RouteMap } from "@/lib/routeMap";
import { useApi } from "@/lib/useApi";
import { getPosition } from "@/lib/useLocation";
import { LoadFailed } from "../LoadFailed";

export default function ShopsPage() {
  const { t, lang } = useLang();
  const router = useRouter();
  const plan = useApi<Plan>("/field/sr/routes");
  const mode = useApi<RouteMap>("/field/sr/route-map");
  const tap = !!mode.data?.demo && !inPhoneApp(); // click mode: the shop is the position, so the manager's map moves too
  const ready = !!(mode.data || mode.error); // a tap before this is known would take the wrong way
  const [busy, setBusy] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function start(shopId: number, openVisit: number | null) {
    setBusy(shopId);
    setProblem(null);
    try {
      // an open visit goes on where it stopped; a new one starts the clock here, with the SR's position
      const id = openVisit ?? (tap ? (await api<{ visit_id: number }>("/field/sr/demo/step", { method: "POST", json: { shop_id: shopId } })).visit_id
        : (await api<{ id: number }>("/field/sr/visits", { method: "POST", json: { shop_id: shopId, ...(await getPosition()) } })).id);
      router.push(`/sr/shops/order?visit=${id}&shop=${shopId}`);
    } catch (e) {
      setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : (e as Error).message);
      setBusy(null);
    }
  }

  if (plan.error) return <LoadFailed error={`${t("shopsError")} ${plan.error}`} onRetry={plan.reload} />;
  if (!plan.data) return <Loading what={t("shops")} />;
  if (!plan.data.market) return <Page title={t("shops")} icon="route"><Empty title={t("todayEmpty")}>{t("todayEmptyText")}</Empty></Page>;
  return (
    <Page title={t("todayMarket", { market: plan.data.market.name })} icon="route">
      {problem && <ErrorBox error={problem} />}
      {plan.data.routes.map((r) => (
        <Card key={r.id} title={t("routeName", { route: r.name })}>
          <ol className="divide-y divide-hairline">
            {r.shops.map((s) => {
              const key = shopStatusKey(s.status);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3" data-testid="shop-row">
                  <div className="max-w-full flex-1 space-y-1">
                    <div className="break-words font-medium text-ink">{digits(String(s.seq), lang)}. {s.name ?? s.owner_name}</div>
                    {key && <StatusPill status={s.status === "ordered" ? "good" : "watch"} label={t(key)} />}
                  </div>
                  <div className="shrink-0 whitespace-nowrap">
                    <Button size="lg" kind={s.status === "open" ? "primary" : "secondary"} disabled={busy !== null || !ready} testId="open-shop" onClick={() => start(s.id, s.status === "open" ? s.visit_id : null)}>
                      {busy === s.id ? t("startingVisit") : s.status === "open" ? t("continueVisit") : s.status ? t("visitAgain") : t("startVisit")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
      ))}
    </Page>
  );
}
