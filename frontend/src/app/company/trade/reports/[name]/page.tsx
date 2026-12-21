import { notFound } from "next/navigation";
import { ReportPage } from "@/components/ReportPage";
import { tradeReport } from "@/lib/trade";

export default async function TradeReportPage({ params }: { params: Promise<{ name: string }> }) {
  const r = tradeReport((await params).name);
  if (!r) notFound();
  return <ReportPage title={r.title} intro={r.intro} icon="truck" endpoint={`/trade/reports/${r.name}`} group={r.group} groups={r.groups} totals={r.totals} back={{ href: "/company/trade", label: "Trade" }} />;
}
