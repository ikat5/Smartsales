"use client";
import { ReportPage } from "@/components/ReportPage";
import { Notice } from "@/components/ui";
import { countRule } from "@/lib/report";
import { breachWarnings } from "@/lib/tracking";

const breachRule = countRule("breaches", "Left the market", "Stayed inside");

export default function BreachesPage() {
  return (
    <ReportPage
      title="Left the market"
      icon="info"
      endpoint="/field/reports/breaches"
      group="person"
      status={breachRule}
      intro="Each time a salesman went outside the market fence during working hours: when they left, when they came back, the route and the minutes. A breach not closed by work end counts to work end. Group by person, market or region."
    >
      {(data) => breachWarnings(data).map((w) => <Notice key={w} kind="warn">{w}</Notice>)}
    </ReportPage>
  );
}
