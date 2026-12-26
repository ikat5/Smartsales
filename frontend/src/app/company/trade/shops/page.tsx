"use client";
import { ShopRequests } from "@/components/ShopRequests";
import { Page } from "@/components/ui";

export default function CompanyShopRequestsPage() {
  return (
    <Page title="New shops" back={{ href: "/company/trade", label: "Trade" }} intro="Shops that asked to join. The nearest dealer sends a salesman and decides; you can do it for any dealer, and pick the market when no dealer is near.">
      <ShopRequests lang="en" company />
    </Page>
  );
}
