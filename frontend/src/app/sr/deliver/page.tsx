"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { DeliveryForm, FailedForm } from "@/components/OrderDrawer";
import { Card, Empty, Loading, Page } from "@/components/ui";
import type { DealerOrderLine } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

type Order = { id: number; order_no: string; shop: string; status: string; rest_open: boolean; return_reasons: string[]; lines: (DealerOrderLine & { left: number })[] };

/** The salesman hands an accepted order to a shop on today's list. */
function Deliver() {
  const { t } = useLang();
  const router = useRouter();
  const id = Number(useSearchParams().get("order"));
  const { data: o, error, reload } = useApi<Order>(id ? `/field/sr/orders/${id}` : null);
  const back = { href: "/sr/shops", label: t("backToShops") };
  if (error) return <LoadFailed error={error} onRetry={reload} />;
  if (!o) return <Loading what={t("orders")} />;
  const lines = o.lines.filter((l) => l.left > 0).map((l) => ({ ...l, qty: l.left }));
  const open = (o.status === "placed" || o.rest_open) && lines.length > 0;
  const done = () => router.push("/sr/shops");
  return (
    <Page title={t("deliverTitle", { no: o.order_no })} back={back}>
      {!open ? <Empty title={t("deliverDone")} /> : (
        <>
          <Card title={o.shop}><DeliveryForm order={{ id: o.id, order_no: o.order_no, lines }} root="/field/sr" returnReasons={o.return_reasons} onSaved={done} onCancel={done} /></Card>
          <FailedForm id={o.id} root="/field/sr" onSaved={done} />
        </>
      )}
    </Page>
  );
}

export default function DeliverPage() {
  return <Suspense fallback={<Loading />}><Deliver /></Suspense>;
}
