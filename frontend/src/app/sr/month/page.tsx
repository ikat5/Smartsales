"use client";
import { Bar, Card, Loading, Page } from "@/components/ui";
import { useLang, type Key } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { percent, type SrMonth } from "@/lib/trading";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

/** The salesman's targets of this month against the goods that were delivered. */
export default function MonthPage() {
  const { t, lang } = useLang();
  const { data: d, error, reload } = useApi<SrMonth>("/field/sr/month");
  if (error) return <LoadFailed error={error} onRetry={reload} />;
  if (!d) return <Loading what={t("moTitle")} />;
  const n = (v: number) => digits(String(v), lang);
  return (
    <Page title={t("moTitle")} back={{ href: "/sr", label: t("homeTab") }}>
      <Card>
        <dl className="grid grid-cols-2 gap-4" data-testid="month-sums">
          {([["moVisits", n(d.visits)], ["moOrders", n(d.visits_with_order)], ["moSold", money(d.amount, lang)], ["moMoney", money(d.collected, lang)]] as [Key, string][]).map(([k, v]) => (
            <div key={k} className="min-w-0"><dt className="text-ink-2">{t(k)}</dt><dd className="break-words text-lg font-semibold tabular-nums text-ink">{v}</dd></div>
          ))}
        </dl>
      </Card>
      <Card title={t("rpProducts")}>
        <p className="text-ink-2">{t("moNote")}</p>
        {!d.products.length ? <p className="mt-3 text-ink">{t("moEmpty")}</p> : (
          <ul className="mt-2 divide-y divide-hairline">
            {d.products.map((p) => (
              <li key={p.product_id} className="space-y-2 py-3" data-testid="month-product">
                <div className="flex justify-between gap-3"><span className="min-w-0 break-words font-medium text-ink">{p.name}</span><span className="tabular-nums text-ink">{percent(p.delivered, p.target, lang)}</span></div>
                <div className="text-ink-2">{digits(t(p.target > 0 ? "moTarget" : "moNoTarget", { done: p.delivered, target: p.target }), lang)}</div>
                {p.target > 0 && <Bar value={p.delivered} max={p.target} label={`${p.name}: ${percent(p.delivered, p.target, lang)}`} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}
