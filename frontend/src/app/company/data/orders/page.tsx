"use client";
import { useState } from "react";
import { orderLink } from "@/components/DataPages";
import { DataFilterBar, DataTable } from "@/components/DataTable";
import { Page } from "@/components/ui";
import type { DataFilters } from "@/lib/dataTables";

export default function DataOrders() {
  const [filters, setFilters] = useState<DataFilters>({});
  return (
    <Page title="Order lines" intro="One row for each product of each order, with everything known when it was placed. “All columns” adds the shop, the place, the prices, the weather and the calendar.">
      <DataFilterBar value={filters} onChange={setFilters} />
      <DataTable name="lines" title="Order lines" filters={filters} href={orderLink} />
    </Page>
  );
}
