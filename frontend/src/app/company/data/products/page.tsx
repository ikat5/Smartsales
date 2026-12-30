"use client";
import { useState } from "react";
import { DataFilterBar, DataTable } from "@/components/DataTable";
import { Page } from "@/components/ui";
import type { DataFilters } from "@/lib/dataTables";

export default function DataProducts() {
  const [filters, setFilters] = useState<DataFilters>({});
  return (
    <Page title="Products" intro="Every product of the company, also those nobody ordered. Open one for its orders, prices, stock and campaigns.">
      <DataFilterBar value={filters} onChange={setFilters} hide={["product_id"]} />
      <DataTable name="products" title="Products" filters={filters} href={(r) => `/company/data/products/${r.id}`} />
    </Page>
  );
}
