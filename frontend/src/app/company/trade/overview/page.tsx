"use client";
import { Card, Empty, ErrorBox, LinkButton, Loading, Page, Table } from "@/components/ui";
import { bdt, num } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Dealer = { id: number; name: string; phone: string | null; waiting: number; late: number; sales: number; owed: number; overdue: number; returns: number; closings: number; messages: number; low_stock: string[] | null };
const BACK = { href: "/company/trade", label: "Trade" };
const bold = (n: number, text = num(n)) => (n > 0 ? <strong className="text-ink">{text}</strong> : text);

/** Every dealer in one table: what waits, what is late, what shops owe. */
export default function OverviewPage() {
  const { data, error, reload } = useApi<{ day: string; dealers: Dealer[] }>("/trade/overview");
  const all = data?.dealers;
  return (
    <Page title="Dealers at a glance" back={BACK} intro="Numbers of today, and goods delivered in the last 30 days. Dealers do the work; here you see where it stops.">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !all ? <Loading what="Loading dealers" /> : !all.length ? (
        <Empty title="No dealers yet" action={<LinkButton href="/company/trade/dealers">Add a dealer</LinkButton>} />
      ) : (
        <Card>
          <Table testId="overview" head={["Dealer", "Orders waiting", "Deliveries late", "Delivered, 30 days", "Shops owe", "Overdue", "Returns", "Hand-overs", "Messages", "Low stock"]}
            align={["left", "right", "right", "right", "right", "right", "right", "right", "right", "left"]}
            rows={all.map((d) => [<span key="n">{d.name}<span className="block text-ink-2">{d.phone ?? "No phone"}</span></span>, bold(d.waiting), bold(d.late), bdt(d.sales), bdt(d.owed), bold(d.overdue, bdt(d.overdue)), bold(d.returns), bold(d.closings), bold(d.messages),
              d.low_stock == null ? "Keeps no stock here" : d.low_stock.length ? d.low_stock.join(", ") : "–"])} />
          <p className="mt-3 text-sm text-ink-2">Overdue: shops whose promised payment day has passed. Low stock: less than three days left at the pace of the last two weeks, or promised twice.</p>
        </Card>
      )}
    </Page>
  );
}
