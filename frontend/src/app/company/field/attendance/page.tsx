import { ReportPage } from "@/components/ReportPage";

export default function AttendancePage() {
  return (
    <ReportPage
      title="Attendance"
      icon="users"
      endpoint="/field/reports/attendance"
      intro="Days each salesman was assigned to a market, how many they checked in, and how many were on time or late. Group by person, market or region."
    />
  );
}
