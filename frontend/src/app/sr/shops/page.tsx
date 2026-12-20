"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Empty, ErrorBox, Loading, Page } from "@/components/ui";
import { api } from "@/lib/api";
import { translate, useLang } from "@/lib/i18n";
import type { GeoProblem } from "@/lib/location";
import { shopStatusKey, type Plan } from "@/lib/order";
import { useApi } from "@/lib/useApi";
import { getPosition } from "@/lib/useLocation";

export default function ShopsPage() {
  const { t, lang } = useLang();
  const router = useRouter();
  const plan = useApi<Plan>("/field/sr/routes");
  const [busy, setBusy] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function start(shopId: number, openVisit: number | null) {
    setBusy(shopId);
    setProblem(null);
    try {
      // an open visit goes on where it stopped; a new one starts the clock here, with the SR's position
      const id = openVisit ?? (await api<{ id: number }>("/field/sr/visits", { method: "POST", json: { shop_id: shopId, ...(await getPosition()) } })).id;
      router.push(`/sr/shops/order?visit=${id}&shop=${shopId}`);
    } catch (e) {
      setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : (e as Error).message);
      setBusy(null);
    }
  }

  if (plan.error) return <ErrorBox error={`${t("shopsError")} ${plan.error}`} />;
  if (!plan.data) return <Loading what={t("shops")} />;
  if (!plan.data.market) return <Page title={t("shops")} icon="route"><Empty title={t("todayEmpty")}>{t("todayEmptyText")}</Empty></Page>;
  return (
    <Page title={t("todayMarket", { market: plan.data.market.name })} icon="route">
      {problem && <ErrorBox error={problem} />}
      {plan.data.routes.map((r) => (
        <Card key={r.id} title={t("routeName", { route: r.name })}>
          <ol className="divide-y divide-slate-100">
            {r.shops.map((s) => {
              const key = shopStatusKey(s.status);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5" data-testid="shop-row">
                  <div className="min-w-0">
                    <div className="truncate text-base font-medium text-slate-900">{s.seq}. {s.name ?? s.owner_name}</div>
                    {key && <div className="text-xs text-slate-600">{t(key)}</div>}
                  </div>
                  <Button kind={s.status === "open" ? "primary" : "secondary"} disabled={busy !== null} testId="open-shop" onClick={() => start(s.id, s.status === "open" ? s.visit_id : null)}>
                    {busy === s.id ? t("startingVisit") : s.status === "open" ? t("continueVisit") : s.status ? t("visitAgain") : t("startVisit")}
                  </Button>
                </li>
              );
            })}
          </ol>
        </Card>
      ))}
    </Page>
  );
}
