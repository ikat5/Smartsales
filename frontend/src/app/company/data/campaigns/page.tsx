"use client";
import { useState } from "react";
import { useSession } from "@/components/Shell";
import { Button, Card, Empty, ErrorBox, Field, Loading, Page, Select, Table, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import type { DataOptions } from "@/lib/dataTables";
import { bdt, num, pct, shortDate } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Kind = "discount" | "bundle" | "gift" | "display" | "other";
type Campaign = { id: number; name: string; kind: Kind; discount_pct: number | null; price: number | null; offer: string | null; products: number[] | null; from_day: string; to_day: string; removed_at: string | null; orders: number };
const KIND: Record<Kind, string> = { discount: "Lower price", bundle: "More pieces (buy some, get some)", gift: "Gift", display: "Display in the shop", other: "Other" };
const EMPTY = { name: "", kind: "discount" as Kind, from_day: "", to_day: "", discount_pct: "", price: "", offer: "", product: "" };

/** A record only. The prices of orders come from the price list, never from here. */
export default function DataCampaigns() {
  const { readOnly } = useSession();
  const { data, error, reload } = useApi<Campaign[]>("/data/promotions");
  const products = useApi<DataOptions>("/data/options").data?.products ?? [];
  const [f, setF] = useState(EMPTY);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function send(path: string, init: Parameters<typeof api>[1]) {
    setBusy(true);
    setFailed(null);
    try {
      await api(path, init);
      reload();
      return true;
    } catch (e) {
      setFailed((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page title="Campaigns" intro="Write down offers and discounts, so nobody later takes a campaign for normal demand. This does not change any price: set prices under Trade." ready={!!data}>
      {failed && <ErrorBox error={failed} />}
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading campaigns" /> : !data.length ? <Empty title="No campaign yet">Add the first one below.</Empty> : (
        <Card title="Campaigns">
          <Table testId="campaigns" head={["Name", "Kind", "Days", "Offer", "Products", "Orders", ""]} align={["left", "left", "left", "left", "right", "right", "left"]}
            rows={data.map((c) => [c.name, KIND[c.kind], `${shortDate(c.from_day)} to ${shortDate(c.to_day)}`, [c.discount_pct != null && pct(Number(c.discount_pct)), c.price != null && bdt(Number(c.price)), c.offer].filter(Boolean).join(", ") || "–", c.products ? num(c.products.length) : "All", num(c.orders),
              c.removed_at ? "Taken out" : readOnly ? "" : <Button key="x" kind="secondary" disabled={busy} onClick={() => send(`/data/promotions/${c.id}`, { method: "DELETE" })}>Take out</Button>])} />
        </Card>
      )}
      {!readOnly && (
        <Card title="Add a campaign">
          <form className="grid gap-4 sm:grid-cols-2" data-testid="campaign-form" onSubmit={async (e) => {
            e.preventDefault();
            if (await send("/data/promotions", { method: "POST", json: { name: f.name, kind: f.kind, from_day: f.from_day, to_day: f.to_day, discount_pct: f.discount_pct ? Number(f.discount_pct) : null, price: f.price ? Number(f.price) : null, offer: f.offer || null, products: f.product ? [Number(f.product)] : [] } })) setF(EMPTY);
          }}>
            <Field label="Name"><input className={inputCls} required minLength={2} maxLength={120} value={f.name} onChange={set("name")} /></Field>
            <Select<Kind> label="Kind" value={f.kind} onChange={(kind) => setF({ ...f, kind })} options={(Object.keys(KIND) as Kind[]).map((k) => ({ value: k, label: KIND[k] }))} />
            <Field label="First day"><input type="date" className={inputCls} required value={f.from_day} onChange={set("from_day")} /></Field>
            <Field label="Last day"><input type="date" className={inputCls} required min={f.from_day} value={f.to_day} onChange={set("to_day")} /></Field>
            <Field label="Discount in percent"><input type="number" inputMode="decimal" min={0.01} max={100} step="0.01" className={inputCls} value={f.discount_pct} onChange={set("discount_pct")} /></Field>
            <Field label="Price during the campaign (BDT)"><input type="number" inputMode="decimal" min={0.01} step="0.01" className={inputCls} value={f.price} onChange={set("price")} /></Field>
            <Field label="Offer in words" hint="Example: buy 10, get 1"><input className={inputCls} maxLength={300} value={f.offer} onChange={set("offer")} /></Field>
            <Select<string> label="Product" value={f.product} onChange={(product) => setF({ ...f, product })} options={[{ value: "", label: "All products" }, ...products.map((p) => ({ value: String(p.id), label: `${p.name} (${p.sku})` }))]} />
            <div className="sm:col-span-2"><Button type="submit" loading={busy}>Add campaign</Button></div>
          </form>
        </Card>
      )}
    </Page>
  );
}
