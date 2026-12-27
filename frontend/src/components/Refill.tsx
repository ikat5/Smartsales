"use client";
import { Button, Card } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { digits, setQty, type Cart } from "@/lib/order";
import { refillNow, type Refill as Data } from "@/lib/trading";
import { useApi } from "@/lib/useApi";

/** What the shop may need, with the reason. Shown only when there is something; an error here must not stop an order. */
export function Refill({ path, cart, onChange }: { path: string | null; cart: Cart; onChange: (c: Cart) => void }) {
  const { t, lang } = useLang();
  const { data } = useApi<Data>(path);
  const now = data?.products ? refillNow(data) : [];
  if (data?.products && !data.products.length) return <p className="px-1 text-base text-ink-2" data-testid="refill-none">{digits(t("rfNone", { n: data.needed }), lang)}</p>;
  if (!now.length) return null;
  return (
    <Card title={t("rfTitle")}>
      <p className="text-base text-ink-2">{t("rfText")}</p>
      <ul className="mt-2 divide-y divide-hairline">
        {now.map((p) => (
          <li key={p.product_id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-base" data-testid="refill">
            <div className="min-w-0 flex-1 basis-48"><div className="break-words font-medium text-ink">{p.name}</div>
              <div className="text-ink-2">{digits(t(p.state === "stopped" ? "rfStopped" : "rfWhy", { gap: p.gap_days, since: p.since_days, times: p.times }), lang)}</div></div>
            <Button size="lg" kind="secondary" disabled={!!cart[p.product_id]} onClick={() => onChange(setQty(cart, p.product_id, p.qty))} testId="refill-add">{digits(t("rfAdd", { n: p.qty }), lang)}</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
