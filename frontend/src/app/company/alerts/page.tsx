import { ReportPage } from "@/components/ReportPage";

export default function AlertsPage() {
  return (
    <ReportPage
      title="Alerts"
      icon="bell"
      endpoint="/reports/alerts"
      intro="Late and on-time arrivals, salesmen who left their market, short and long visits, failed pushes and high wastage."
    />
  );
}
