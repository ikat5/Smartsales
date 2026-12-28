import Link from "next/link";
import { Card, Page } from "@/components/ui";
import { TRADE_REPORTS } from "@/lib/trade";

export default function CompanyTradePage() {
  return (
    <Page title="Trade" icon="truck" intro="Dealers, what SRs order from shops, and what shops refuse.">
      <div className="grid gap-4 sm:grid-cols-2">
        {([["overview", "Dealers at a glance", "Waiting and late orders, what shops owe, overdue payments, low stock and open answers of each dealer."],
          ["orders", "Orders from dealers", "Dealers ask for cartons. Approve all, a part or none, then send the goods with a challan."],
          ["accounts", "Dealer accounts", "What each dealer owes the company, how old it is, payments by cash, bank or mobile, and the credit limit."],
          ["areas", "Dealer areas", "Which dealer serves which market or area. Ask for a suggestion, change it, publish it from a day."],
          ["holidays", "Holidays", "One day or every week, for all dealers, some dealers or some areas. No route is planned on them."],
          ["emergencies", "Emergencies", "Breakdowns and accidents that salesmen reported, what the dealer did, and how long it took."],
          ["prices", "Products and prices", "Set a price that starts on a day, add a picture, or stop selling a product. Old orders keep their price."],
          ["receipts", "Goods received", "What each dealer counted when the goods arrived, against what was sent."],
          ["missed", "Missed shops", "Shops that were planned but not visited, by salesman, with the reason, and those that still wait."],
          ["audit", "Who did what", "The latest changes of orders, money, stock and prices, with the person."]] as const).map(([path, title, text]) => (
          <Card key={path} title={<Link href={`/company/trade/${path}`} className="text-teal-800 hover:underline">{title}</Link>}>
            <p className="text-sm text-slate-600">{text}</p>
          </Card>
        ))}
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
