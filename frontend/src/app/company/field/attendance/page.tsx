"use client";
import { ReportPage } from "@/components/ReportPage";
import { countRule } from "@/lib/report";

const lateRule = countRule("late", "Late", "On time");

export default function AttendancePage() {
  return (
    <ReportPage
      title="Attendance"
      icon="users"
      endpoint="/field/reports/attendance"
      status={lateRule}
      intro="Days each salesman was assigned to a market, how many they checked in, and how many were on time or late. Group by person, market or region."
    />
  );
}
