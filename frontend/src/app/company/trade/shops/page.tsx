"use client";
import { useState } from "react";
import { RemovePerson } from "@/components/RemovePerson";
import { useSession } from "@/components/Shell";
import { ShopRequests } from "@/components/ShopRequests";
import { TagBadge } from "@/components/Tag";
import { Card, Empty, ErrorBox, Field, Loading, Page, Table, inputCls } from "@/components/ui";
import { searchShops, type ShopRow } from "@/lib/search";
import { useApi } from "@/lib/useApi";

const SHOWN = 50; // rows on the page at once; the search finds the rest

/** Every shop of the company, and people with a login who wait for a shop. */
function AllShops() {
  const { readOnly } = useSession();
  const { data, error, reload } = useApi<ShopRow[]>("/trade/people/shops");
  const [q, setQ] = useState("");
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading what="Loading shops" />;
  const found = searchShops(data, q);
  return (
    <Card title={`All shops (${data.length})`}>
      <Field label="Search"><input type="search" className={inputCls} placeholder="Shop, owner, mobile, login, market or dealer" value={q} onChange={(e) => setQ(e.target.value)} data-testid="shop-search" /></Field>
      <div className="mt-3">
        {!found.length ? <Empty title={data.length ? "No shop found" : "No shops yet"}>{data.length ? "Try another word." : "A shop appears here when its request is approved, or when you upload a list."}</Empty> : (
          <Table testId="all-shops" head={["Shop", "Owner", "Login", "Market", "Dealer", "Source", ""]} rows={found.slice(0, SHOWN).map((s) => [
            s.kind === "request" ? `${s.name} (request)` : s.name, s.owner_name ?? "–", s.login ?? "No login", s.market ?? "–", s.dealer ?? "–", <TagBadge key="t" tag={s.source_tag} source="Shop list" />,
            readOnly ? "" : <RemovePerson key="r" kind={s.kind} id={s.id} name={s.name} onRemoved={reload} />])} />
        )}
        {found.length > SHOWN && <p className="mt-2 text-sm text-ink-2">The first {SHOWN} of {found.length} are shown; search to find the others.</p>}
      </div>
    </Card>
  );
}

export default function CompanyShopsPage() {
  return (
    <Page title="Shops" back={{ href: "/company/trade", label: "Trade" }} intro="Shops that asked to join, and all shops you have. The nearest dealer sends a salesman and decides about a request; you can do it for any dealer, and pick the market when no dealer is near.">
      <ShopRequests lang="en" company />
      <AllShops />
    </Page>
  );
}
