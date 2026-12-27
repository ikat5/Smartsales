"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PaymentForm } from "@/components/PaymentForm";
import { ShopSettings } from "@/components/ShopSettings";
import { Statement } from "@/components/Statement";
import { Card, Empty, ErrorBox, Field, LinkButton, Loading, Notice, Page, inputCls } from "@/components/ui";
import type { Account } from "@/lib/dealerOps";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

type Shop = { id: number; name: string; phone: string | null; market: string; owner_name?: string | null; closed?: "temporary" | "permanent" | null; credit_limit?: number | null };

function ShopList() {
  const { t } = useLang();
  const { data, error, reload } = useApi<Shop[]>("/trade/dealer/shops");
  const [q, setQ] = useState("");
  if (error) return <Page title={t("accounts")}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data) return <Loading what={t("accounts")} />;
  const found = data.filter((s) => `${s.name} ${s.market} ${s.phone ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Page title={t("accounts")} back={{ href: "/dealer", label: t("today") }}>
      {!data.length ? <Empty title={t("mapEmpty")}>{t("mapEmptyText")}</Empty> : (
        <Card>
          <Field label={t("planFind")}><input className={`${inputCls} !min-h-12 !text-base`} type="search" value={q} data-testid="find-shop" onChange={(e) => setQ(e.target.value)} /></Field>
          <ul className="mt-3 divide-y divide-hairline">
            {found.slice(0, 50).map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-base" data-testid="shop-row">
                <div className="min-w-0"><div className="break-words font-medium text-ink">{s.name}</div><div className="break-words text-ink-2">{s.market}{s.closed && ` · ${t(`sh_${s.closed}`)}`}</div></div>
                <LinkButton href={`/dealer/account?shop=${s.id}`} kind="secondary" size="lg">{t("reqOpen")}</LinkButton>
              </li>
            ))}
          </ul>
          {found.length > 50 && <p className="mt-2 text-base text-ink-2">{t("planMore", { n: found.length - 50 })}</p>}
        </Card>
      )}
    </Page>
  );
}

function ShopAccount({ id }: { id: number }) {
  const { t } = useLang();
  const { data, error, reload } = useApi<Account & Omit<Shop, "market">>(`/trade/dealer/shops/${id}/account`);
  const back = { href: "/dealer/account", label: t("accounts") };
  if (error) return <Page title={t("accounts")} back={back}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data) return <Loading what={t("accounts")} />;
  return (
    <Page title={t("accountOf", { shop: data.name })} back={back}>
      <div className="flex flex-wrap gap-2">
        <LinkButton href={`/dealer/account/order?shop=${id}`} size="lg">{t("phoneOrder")}</LinkButton>
        <PaymentForm path={`/trade/dealer/shops/${id}/payment`} owed={data.owed} phone={data.phone} older onSaved={reload} />
      </div>
      {data.closed && <Notice kind="warn">{t(`sh_${data.closed}`)}</Notice>}
      <Statement data={data} onChanged={reload} />
      <ShopSettings shop={data} onSaved={reload} />
    </Page>
  );
}

function Accounts() {
  const id = Number(useSearchParams().get("shop"));
  return id ? <ShopAccount key={id} id={id} /> : <ShopList />;
}

export default function AccountPage() {
  return <Suspense fallback={<Loading />}><Accounts /></Suspense>;
}
