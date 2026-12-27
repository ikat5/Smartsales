"use client";
import { ReturnRow } from "@/components/ReturnRow";
import { MyMessages, PaidForm } from "@/components/ShopMessages";
import { Statement } from "@/components/Statement";
import { Card, Empty, Loading, Page } from "@/components/ui";
import type { Account, Return } from "@/lib/dealerOps";
import { useLang } from "@/lib/i18n";
import type { MyShop, ShopProduct } from "@/lib/shop";
import type { Message } from "@/lib/trading";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../../sr/LoadFailed";
import { ReturnForm } from "../../sr/shops/order/ReturnForm";

/** What the shop owes, its payments and deliveries, and goods it wants to give back. */
export default function ShopAccountPage() {
  const { t } = useLang();
  const shop = useApi<MyShop>("/shops/me");
  const open = !!shop.data?.can_order;
  const account = useApi<Account>(open ? "/shops/me/account" : null);
  const returns = useApi<{ returns: Return[] }>(open ? "/shops/me/returns" : null);
  const told = useApi<Message[]>(open ? "/shops/me/messages" : null);
  const products = useApi<ShopProduct[]>(open ? "/shops/me/products" : null);
  const failed = shop.error ?? account.error ?? returns.error ?? products.error ?? told.error;
  if (failed) return <LoadFailed error={failed} onRetry={() => [shop, account, returns, products, told].forEach((x) => x.reload())} />;
  if (!shop.data || (open && (!account.data || !returns.data || !products.data))) return <Loading what={t("tabAccount")} />;
  if (!account.data || !returns.data || !products.data) return <Page title={t("tabAccount")}><Empty title={t("notYetOrder")} /></Page>;
  return (
    <Page title={t("tabAccount")}>
      <PaidForm onSaved={told.reload} />
      <MyMessages list={told.data ?? []} />
      <Statement data={account.data} onWrong={told.reload} />
      <Card title={t("retAsk")}><ReturnForm products={products.data} onSaved={returns.reload} /></Card>
      {returns.data.returns.length > 0 && <Card title={t("returns")}><ul className="divide-y divide-hairline">{returns.data.returns.map((r) => <li key={r.id} className="py-3"><ReturnRow r={r} /></li>)}</ul></Card>}
    </Page>
  );
}
