"use client";
import { useState } from "react";
import { Card, Empty, ErrorBox, Loading, Page, Select, Table } from "@/components/ui";
import type { MissedReport } from "@/lib/dealerApp";
import { longDate, num } from "@/lib/format";
import { translate, type Key } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

const WAITS: Record<string, string> = { ask: "The dealer must decide", moving: "Goes to the next route", moved: "On a later route" };

/** Shops that were planned but not visited, and those that still wait after three days. */
export default function MissedPage() {
  const [period, setPeriod] = useState("week");
  const { data, error, reload } = useApi<MissedReport>(`/trade/missed/report?period=${period}`);
  return (
    <Page title="Missed shops" back={{ href: "/company/trade", label: "Trade" }} intro="A shop that was planned but not visited moves to the next route, unless the dealer decides otherwise.">
      <div className="w-48"><Select label="Period" value={period} onChange={setPeriod} testId="missed-period" options={[{ value: "day", label: "Today" }, { value: "week", label: "Last 7 days" }, { value: "month", label: "Last 30 days" }]} /></div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading the report" /> : (
        <>
          <Card title="By salesman">
            {!data.salesmen.length ? <Empty title="No routes in this period" /> : <Table testId="missed-table" head={["Salesman", "Dealer", "Planned", "Visited", "Missed", "Moved here, visited", "Why missed"]} align={["left", "left", "right", "right", "right", "right", "left"]}
              rows={data.salesmen.map((m) => [m.name, m.dealer ?? "", num(m.planned), num(m.visited), num(m.missed), `${num(m.moved_visited)} of ${num(m.moved)}`,
                Object.entries(m.reasons).map(([why, n]) => `${translate("en", `miss_${why}` as Key)}: ${num(n)}`).join(", ")])} />}
          </Card>
          <Card title="Missed three days or more, still waiting">
            {!data.waiting?.length ? <p className="text-ink-2">None.</p> : <Table testId="missed-waiting" head={["Shop", "Salesman", "Dealer", "Days missed", "Now"]} align={["left", "left", "left", "right", "left"]}
              rows={data.waiting.map((w) => [w.shop, w.salesman, w.dealer, num(w.missed_days), `${WAITS[w.status] ?? w.status}${w.to_day ? `, ${longDate(w.to_day)}` : ""}`])} />}
          </Card>
        </>
      )}
    </Page>
  );
}
