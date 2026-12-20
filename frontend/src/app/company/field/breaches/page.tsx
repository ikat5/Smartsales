"use client";
import { ReportPage } from "@/components/ReportPage";
import { Notice } from "@/components/ui";
import { breachWarnings } from "@/lib/tracking";

export default function BreachesPage() {
  return (
    <ReportPage
      title="Left the market"
      icon="info"
      endpoint="/field/reports/breaches"
      group="person"
      intro="Each time a salesman went outside the market fence during working hours: when they left, when they came back, the route and the minutes. A breach not closed by work end counts to work end. Group by person, market or region."
    >
      {(data) => breachWarnings(data).map((w) => <Notice key={w} kind="warn">{w}</Notice>)}
    </ReportPage>
  );
}
