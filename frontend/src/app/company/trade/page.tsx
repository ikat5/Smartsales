import Link from "next/link";
import { Card, Page } from "@/components/ui";
import { TRADE_REPORTS } from "@/lib/trade";

export default function CompanyTradePage() {
  return (
    <Page title="Trade" icon="truck" intro="Dealers, what SRs order from shops, and what shops refuse.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card title={<Link href="/company/trade/dealers" className="text-teal-800 hover:underline">Dealers</Link>}>
          <p className="text-sm text-slate-600">The dealer list, the markets each dealer serves, and their logins.</p>
        </Card>
        <Card title={<Link href="/company/trade/shops" className="text-teal-800 hover:underline">New shops</Link>}>
          <p className="text-sm text-slate-600">Shops that signed up themselves, the visit of the salesman, and the decision.</p>
        </Card>
        <Card title={<Link href="/company/trade/lifting" className="text-teal-800 hover:underline">Lifting</Link>}>
          <p className="text-sm text-slate-600">What each dealer lifts from the company, in cartons, with the amount. These are the primary sales.</p>
        </Card>
        <Card title={<Link href="/company/trade/cash" className="text-teal-800 hover:underline">Cash book</Link>}>
          <p className="text-sm text-slate-600">Cash in and cash out of each dealer, and how many dealers lifted today and for how much.</p>
        </Card>
        {TRADE_REPORTS.map((r) => (
          <Card key={r.name} title={<Link href={`/company/trade/reports/${r.name}`} className="text-teal-800 hover:underline">{r.title}</Link>}>
            <p className="text-sm text-slate-600">{r.intro}</p>
          </Card>
        ))}
      </div>
    </Page>
  );
}
