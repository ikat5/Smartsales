"use client";
import { InvoicePage } from "@/components/InvoicePage";

export default function Invoice() {
  return <InvoicePage root="/shops/me" back="/shop/orders" />;
}
