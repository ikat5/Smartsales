"use client";
import { useState } from "react";
import { barDay, type WorkDay } from "@/lib/pastDays";
import { longDay } from "@/lib/appLook";
import { useLang } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { DayChart } from "./DayChart";
import { Segments } from "./patterns";

/** The salesman's days as a graph: the shops visited or the sales. */
export function WorkGraph({ days, value, onChange }: { days: WorkDay[]; value: string | null; onChange: (day: string) => void }) {
  const { t, lang } = useLang();
  const [what, setWhat] = useState<"visited" | "sold">("visited");
  const text = (d: WorkDay) => (what === "sold" ? money(d.sold, lang) : digits(d.planned ? t("dayOf", { done: d.visited, n: Math.max(d.planned, d.visited) }) : t("planShops", { n: d.visited }), lang));
  return (
    <div className="space-y-4">
      <Segments label={t("pastWork")} value={what} onChange={setWhat} options={[{ value: "visited", label: t("pwShops") }, { value: "sold", label: t("pwSales") }]} testId="graph-what" />
      <DayChart label={t(what === "sold" ? "pwSales" : "pwShops")} value={value} onChange={onChange}
        bars={days.map((d) => { const b = barDay(d.day, lang); return { key: d.day, label: `${b.week}\n${b.date}`, title: digits(longDay(d.day, lang), lang), value: d[what], text: text(d) }; })} />
    </div>
  );
}
