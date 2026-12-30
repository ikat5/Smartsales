"use client";
import { useState } from "react";
import { DataFilterBar, DataTable } from "@/components/DataTable";
import { Notice, Page, Toggle } from "@/components/ui";
import type { DataFilters } from "@/lib/dataTables";

export default function DataWeekly() {
  const [filters, setFilters] = useState<DataFilters>({});
  const [show, setShow] = useState<"weekly" | "area-weekly">("weekly");
  return (
    <Page title="Tables for forecasting" intro="Finished weeks, Monday to Sunday, from the first order on. Weeks without an order are there too, with zero. No forecast is made here.">
      <DataFilterBar value={filters} onChange={setFilters} hide={show === "weekly" ? ["salesman_id", "status", "channel", "locality"] : ["dealer_id", "shop_id", "salesman_id", "status", "channel", "locality", "union", "shop_type", "tier"]} />
      <Toggle value={show} onChange={(v) => { setShow(v); setFilters({ date_from: filters.date_from, date_to: filters.date_to, product_id: filters.product_id }); }} options={[{ value: "weekly", label: "Shop, product, week" }, { value: "area-weekly", label: "Upazila, product, week" }]} label="Show" testId="weekly-tabs" />
      <Notice>Zero pieces in a week with days without dealer stock does not mean that nobody wanted the product. Where the stock is “–”, the dealer keeps no stock in the app.</Notice>
      {show === "weekly" ? <DataTable key="w" name="weekly" title="One row per shop, product and week" filters={filters} /> : <DataTable key="a" name="area-weekly" title="One row per upazila, product and week" filters={filters} />}
    </Page>
  );
}
