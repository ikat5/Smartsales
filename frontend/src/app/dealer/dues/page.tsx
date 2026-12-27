"use client";
import { useState } from "react";
import { PaymentForm } from "@/components/PaymentForm";
import { StatusPill } from "@/components/kit/status-pill";
import { Card, Empty, ErrorBox, LinkButton, Loading, Notice, Page, Select } from "@/components/ui";
import { allShops, type DayPlan } from "@/lib/dayPlan";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

type Dues = { total: number; unknown: number; shops: { id: number; name: string; phone: string | null; owed: number; promised_day: string | null }[] };

function OlderDue({ onSaved }: { onSaved: () => void }) {
  const { t } = useLang();
  const plan = useApi<DayPlan>("/trade/dealer/day-plan"); // it holds every shop of the dealer
  const [picked, setPicked] = useState(0);
  if (plan.error) return <ErrorBox error={plan.error} onRetry={plan.reload} />;
  if (!plan.data) return <Loading what={t("loading")} />;
  const shops = [...allShops(plan.data).values()].sort((a, b) => a.name.localeCompare(b.name));
  const shop = shops.find((s) => s.id === picked);
  return (
    <Card title={t("duesOld")}>
      <p className="mb-3 text-base text-ink-2">{t("duesOldText")}</p>
      <Select label={t("pickShop")} value={picked} onChange={setPicked} testId="older-shop" options={[{ value: 0, label: "–" }, ...shops.map((s) => ({ value: s.id, label: `${s.name} · ${s.market}` }))]} />
      {shop && <div className="mt-3"><PaymentForm key={shop.id} path={`/trade/dealer/shops/${shop.id}/payment`} owed={shop.owed} older open onSaved={() => { setPicked(0); plan.reload(); onSaved(); }} /></div>}
    </Card>
  );
}

/** What shops owe this dealer, the earliest payment day first. */
export default function DuesPage() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<Dues>("/trade/dealer/dues");
  const today = dhakaToday();
  return (
    <Page title={t("dues")} icon="database">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("loading")} /> : (
        <>
          {data.unknown > 0 && <Notice kind="warn">{digits(t("duesUnknown", { n: data.unknown }), lang)}</Notice>}
          {!data.shops.length ? <Empty title={t("duesEmpty")}>{t("duesEmptyText")}</Empty> : (
            <Card title={t("duesTotal", { amount: money(data.total, lang) })}>
              <ul className="divide-y divide-hairline">
                {data.shops.map((s) => (
                  <li key={s.id} className="space-y-2 py-3" data-testid="due-row">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="min-w-0 break-words text-base font-medium text-ink">{s.name}</span>
                      <span className="text-base font-semibold tabular-nums text-ink">{money(s.owed, lang)}</span>
                    </div>
                    <StatusPill status={!s.promised_day ? "watch" : s.promised_day < today ? "problem" : s.promised_day === today ? "watch" : "good"}
                      label={s.promised_day ? t("paysOn", { day: digits(readableDay(s.promised_day, today, lang), lang) }) : t("duesNoDay")} />
                    <PaymentForm path={`/trade/dealer/shops/${s.id}/payment`} owed={s.owed} phone={s.phone} onSaved={reload} />
                    <LinkButton href={`/dealer/account?shop=${s.id}`} kind="secondary" size="lg">{t("tabAccount")}</LinkButton>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <OlderDue onSaved={reload} />
        </>
      )}
    </Page>
  );
}
