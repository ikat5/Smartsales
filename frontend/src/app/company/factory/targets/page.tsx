"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { num } from "@/lib/format";
import { toMonthInput } from "@/lib/srTargets";
import { useApi } from "@/lib/useApi";
import { ReportPage } from "@/components/ReportPage";
import { TagBadge } from "@/components/Tag";
import { Button, Card, Empty, ErrorBox, Field, Table, inputCls } from "@/components/ui";

type TargetItem = {
  salesman_id: number;
  salesman_code: string;
  salesman_name: string;
  product_id: number;
  sku: string;
  product_name: string;
  month: string;
  target_qty: number;
  source_tag: string;
};
type TargetList = {
  month: string;
  items: TargetItem[];
  salesmen: { id: number; ext_id: string; name: string; phone: string | null }[];
  products: { id: number; sku: string; name: string }[];
};

export default function SrTargetsPage() {
  const [month, setMonth] = useState("");
  const { data, error, reload } = useApi<TargetList>(month ? `/factory/sr-targets?month=${month}` : "/factory/sr-targets");
  const [salesmanId, setSalesmanId] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const activeMonth = month || (data ? toMonthInput(data.month) : "");

  async function saveTarget(e: React.FormEvent) {
    e.preventDefault();
    if (!salesmanId || !productId || !activeMonth) return;
    setBusy(true);
    setFormErr(null);
    try {
      await api("/factory/sr-targets", {
        method: "PUT",
        json: { salesman_id: Number(salesmanId), product_id: Number(productId), month: activeMonth, target_qty: Number(qty) },
      });
      setQty("");
      reload();
    } catch (x) {
      setFormErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeTarget(it: TargetItem) {
    setFormErr(null);
    try {
      await api(`/factory/sr-targets?salesman_id=${it.salesman_id}&product_id=${it.product_id}&month=${it.month}`, { method: "DELETE" });
      reload();
    } catch (x) {
      setFormErr((x as Error).message);
    }
  }

  return (
    <ReportPage
      title="SR targets"
      intro="Set a monthly target per SR and product, and track achievement against ordered and delivered quantities."
      icon="target"
      endpoint="/factory/sr-targets/report"
    >
      {() => (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <Link href="/company/targets" className="font-medium text-teal-800 underline hover:text-teal-900">
              View engine shop targets &amp; territories
            </Link>
            <Link href="/company/upload" className="text-slate-600 underline hover:text-slate-900">
              Bulk upload sr_targets (CSV / Excel)
            </Link>
          </div>
          <Card title="Set monthly target" aside="Replaces any existing target for the same SR, product and month">
            {(formErr ?? error) && <div className="mb-3"><ErrorBox error={(formErr ?? error)!} onRetry={formErr ? undefined : reload} /></div>}
            <form onSubmit={saveTarget} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end" data-testid="sr-target-form">
              <Field label="Month">
                <input type="month" className={inputCls} value={activeMonth} onChange={(e) => setMonth(e.target.value)} required />
              </Field>
              <Field label="SR">
                <select className={inputCls} value={salesmanId} onChange={(e) => setSalesmanId(e.target.value)} required data-testid="sr-select">
                  <option value="">Choose an SR…</option>
                  {(data?.salesmen ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.ext_id})</option>)}
                </select>
              </Field>
              <Field label="Product">
                <select className={inputCls} value={productId} onChange={(e) => setProductId(e.target.value)} required data-testid="product-select">
                  <option value="">Choose a product…</option>
                  {(data?.products ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                </select>
              </Field>
              <Field label="Target (pcs)">
                <input type="number" min={0} step="any" className={inputCls} value={qty} onChange={(e) => setQty(e.target.value)} required placeholder="100" data-testid="qty-input" />
              </Field>
              <Button type="submit" disabled={busy || !salesmanId || !productId}>{busy ? "Saving…" : "Save target"}</Button>
            </form>
            {data && data.items.length > 0 && (
              <div className="mt-4">
                <Table
                  testId="sr-targets-list"
                  head={["SR", "Product", "Month", "Target (pcs)", "Source", ""]}
                  align={["left", "left", "left", "right", "left", "right"]}
                  rows={data.items.map((it) => [
                    `${it.salesman_name} (${it.salesman_code})`,
                    `${it.product_name} (${it.sku})`,
                    toMonthInput(it.month),
                    num(it.target_qty),
                    <TagBadge key="t" tag={it.source_tag} source="SR targets" />,
                    <button key="d" type="button" className="min-h-11 px-2 text-xs text-rose-700 underline" onClick={() => void removeTarget(it)}>Remove</button>,
                  ])}
                />
              </div>
            )}
            {data && data.items.length === 0 && (
              <div className="mt-4">
                <Empty title="No targets for this month">Choose an SR and a product above, then save a target.</Empty>
              </div>
            )}
          </Card>
        </div>
      )}
    </ReportPage>
  );
}
