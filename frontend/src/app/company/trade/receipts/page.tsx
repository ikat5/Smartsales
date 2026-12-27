"use client";
import { StatusPill } from "@/components/kit/status-pill";
import { PhotoRow } from "@/components/ShopPhotos";
import { Card, Empty, ErrorBox, Loading, Page, Table } from "@/components/ui";
import { longDate, num } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Line = { product_id: number; name: string; sent: number | null; got: number; damaged: number; differs: boolean };
type Receipt = { id: number; day: string; dealer: string; note: string | null; differs: boolean; lines: Line[]; photos: { id: string; type: string }[] };

/** What dealers counted against what the company sent. */
export default function ReceiptsPage() {
  const { data, error, reload } = useApi<Receipt[]>("/trade/receipts");
  return (
    <Page title="Goods received" back={{ href: "/company/trade", label: "Trade" }} intro="A dealer counts the goods of each lifting. A lifting that was counted can no longer be changed; enter a correction on another day.">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading receipts" /> : !data.length ? <Empty title="No goods counted yet">Dealers count under Today, Goods from the company.</Empty> : data.map((r) => (
        <Card key={r.id} title={`${r.dealer}, ${longDate(r.day)}`} aside={<StatusPill status={r.differs ? "problem" : "good"} label={r.differs ? "Differs" : "All there"} />}>
          <div data-testid="receipt">
            {r.note && <p className="mb-3 break-words text-ink">{r.note}</p>}
            {r.photos?.length > 0 && <div className="mb-3"><PhotoRow base="/trade/receipts" photos={r.photos} lang="en" /></div>}
            <Table head={["Product", "Sent", "Found", "Damaged", "Difference"]} align={["left", "right", "right", "right", "right"]}
              rows={r.lines.map((l) => [l.name, l.sent == null ? "Not known" : num(l.sent), num(l.got), l.damaged ? num(l.damaged) : "", l.sent != null && l.got !== l.sent ? <strong key="d" className="text-ink">{l.got - l.sent! > 0 ? "+" : "−"}{num(Math.abs(l.got - l.sent!))}</strong> : "–"])} />
          </div>
        </Card>
      ))}
    </Page>
  );
}
