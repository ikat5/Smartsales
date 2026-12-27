"use client";
import { useState } from "react";
import { Card, Empty, ErrorBox, Loading, Page, Select, Table } from "@/components/ui";
import { num, stamp } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Kind = "order" | "money" | "stock" | "hand_over" | "price";
type Row = { at: string; kind: Kind; what: string; subject: string | null; amount: number | null; note: string | null; who: string | null; role: string | null };
const KIND: Record<Kind, string> = { order: "Order", money: "Money", stock: "Stock", hand_over: "Hand-over", price: "Price" };
const ROLE: Record<string, string> = { sr: "salesman", salesman: "salesman", dealer: "dealer", shop: "shop", company_user: "company", admin: "admin" };
const words = (s: string) => s.replaceAll("_", " ");

/** The latest changes, newest first. Entries are never deleted; a mistake is taken back with a second entry. */
export default function AuditPage() {
  const { data, error, reload } = useApi<Row[]>("/trade/audit");
  const [kind, setKind] = useState<Kind | "">("");
  const rows = (data ?? []).filter((r) => !kind || r.kind === kind);
  return (
    <Page title="Who did what" back={{ href: "/company/trade", label: "Trade" }} intro="The latest 200 changes of orders, money, stock and prices.">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading changes" /> : !data.length ? <Empty title="Nothing happened yet" /> : (
        <Card>
          <div className="mb-3 max-w-xs"><Select label="Show" value={kind} onChange={setKind} testId="audit-kind" options={[{ value: "", label: "Everything" }, ...(Object.keys(KIND) as Kind[]).map((k) => ({ value: k, label: KIND[k] }))]} /></div>
          <Table testId="audit" head={["When", "What", "About", "Amount", "Who", "Note"]} align={["left", "left", "left", "right", "left", "left"]}
            rows={rows.map((r) => [stamp(r.at), `${KIND[r.kind]}: ${words(r.what)}`, r.subject ?? "–", r.amount == null ? "–" : `${r.kind === "stock" ? "" : "৳"}${num(r.amount, r.kind === "stock" ? 0 : 2)}`, [r.who, r.role && (ROLE[r.role] ?? r.role)].filter(Boolean).join(", ") || "–", r.note ?? "–"])} />
        </Card>
      )}
    </Page>
  );
}
