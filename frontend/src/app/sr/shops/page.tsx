"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useOutbox } from "@/components/Outbox";
import { PaymentForm } from "@/components/PaymentForm";
import { Reasons } from "@/components/Reasons";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Empty, ErrorBox, LinkButton, Loading, Notice, Page } from "@/components/ui";
import { inPhoneApp } from "@/lib/phoneApp";
import { api } from "@/lib/api";
import { translate, useLang } from "@/lib/i18n";
import type { GeoProblem } from "@/lib/location";
import { orderStatusKey } from "@/lib/delivery";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money, shopStatusKey, toDeliver, type Plan } from "@/lib/order";
import { isOffline, keepCopy } from "@/lib/outbox";
import { clock } from "@/lib/alerts";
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

  const waiting = new Set(useOutbox().map((i) => i.shop));
  const loaded = plan.copyOf ? undefined : plan.data;
  useEffect(() => { // keep the orders to deliver on the phone too: at the shop there may be no internet
    const ids = loaded?.routes.flatMap((r) => r.shops).flatMap((s) => s.orders ?? []).filter((o) => o.status !== "requested").map((o) => o.id) ?? [];
    void (async () => { for (const id of ids.slice(0, 40)) await api(`/field/sr/orders/${id}`).then((d) => keepCopy(`/field/sr/orders/${id}`, d), () => undefined); })();
  }, [loaded]);

  async function start(shopId: number, openVisit: number | null) {
    setBusy(shopId);
    setProblem(null);
    try {
      // an open visit goes on where it stopped; a new one starts the clock here, with the SR's position
      const id = openVisit ?? (tap ? (await api<{ visit_id: number }>("/field/sr/demo/step", { method: "POST", json: { shop_id: shopId } })).visit_id
        : (await api<{ id: number }>("/field/sr/visits", { method: "POST", json: { shop_id: shopId, ...(await getPosition()) } })).id);
      router.push(`/sr/shops/order?visit=${id}&shop=${shopId}`);
    } catch (e) {
      if (isOffline(e) && !tap) { // no internet: the phone keeps the time and the place, and sends the whole visit at the end
        const p = await getPosition().catch((x: GeoProblem) => { setProblem(translate(lang, x)); return null; });
        if (p) return router.push(`/sr/shops/order?shop=${shopId}&visit=${openVisit ?? 0}&start=${Date.now()}&lon=${p.lon}&lat=${p.lat}`);
        return setBusy(null);
      }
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
      {plan.copyOf && <Notice kind="warn">{t("offCopy", { time: digits(clock(new Date(plan.copyOf).toISOString()), lang) })}</Notice>}
      {plan.data.routes.map((r) => (
        <Card key={r.id} title={t("routeName", { route: r.name })}>
          <ol className="divide-y divide-hairline">
            {r.shops.map((s) => {
              const key = shopStatusKey(s.status);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3" data-testid="shop-row">
                  <div className="max-w-full flex-1 space-y-1">
                    <div className="break-words font-medium text-ink">{digits(String(s.seq), lang)}. {s.name ?? s.owner_name}</div>
                    <Reasons reasons={s.reasons ?? []} owed={s.owed ?? 0} promised={s.promised_day ?? null} lang={lang} />
                    {waiting.has(s.id) && <StatusPill status="watch" label={t("offShop")} testId="shop-waiting" />}
                    {key && <StatusPill status={s.status === "ordered" ? "good" : "watch"} label={t(key)} />}
                  </div>
                  <div className="shrink-0 whitespace-nowrap">
                    <Button size="lg" kind={s.status === "open" ? "primary" : "secondary"} disabled={busy !== null || !ready} testId="open-shop" onClick={() => start(s.id, s.status === "open" ? s.visit_id : null)}>
                      {busy === s.id ? t("startingVisit") : s.status === "open" ? t("continueVisit") : s.status ? t("visitAgain") : t("startVisit")}
                    </Button>
                  </div>
                  {(s.orders ?? []).map((o) => (
                    <div key={o.id} className="flex basis-full flex-wrap items-center justify-between gap-2 rounded-xl bg-subtle p-3" data-testid="open-order">
                      <div className="min-w-0 text-ink"><span className="font-mono">{o.order_no}</span> · {money(toDeliver(o), lang)}
                        <div className="text-ink-2">{t(orderStatusKey(o.status))} · {digits(readableDay(o.delivery_day, dhakaToday(), lang) || o.delivery_day, lang)}</div></div>
                      {o.status !== "requested" && <LinkButton href={`/sr/deliver?order=${o.id}`} size="lg">{t("deliverNow")}</LinkButton>}
                    </div>
                  ))}
                  {(s.owed ?? 0) > 0 && <div className="basis-full"><PaymentForm path={`/field/sr/shops/${s.id}/payment`} owed={s.owed ?? 0} phone={s.phone} onSaved={plan.reload} /></div>}
                </li>
              );
            })}
          </ol>
        </Card>
      ))}
    </Page>
  );
}
