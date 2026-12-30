"use client";
import { useState } from "react";
import { DataFilterBar, DataTable } from "@/components/DataTable";
import { Notice, Page, Toggle } from "@/components/ui";
import type { DataFilters } from "@/lib/dataTables";

const SHOW = [{ value: "weather", label: "Weather seen" }, { value: "forecasts", label: "Forecasts" }, { value: "calendar", label: "Calendar" }];

export default function DataConditions() {
  const [filters, setFilters] = useState<DataFilters>({});
  const [show, setShow] = useState("weather");
  return (
    <Page title="Weather and calendar" intro="The weather of each upazila on the days its shops ordered, and what kind of day it was.">
      <DataFilterBar value={filters} onChange={setFilters} />
      <Toggle value={show} onChange={setShow} options={SHOW} label="Show" testId="conditions-tabs" />
      {show === "weather" && <DataTable name="weather" title="Weather on order days" filters={filters} />}
      {show === "forecasts" && <DataTable name="forecasts" title="Forecasts, with the time they were made" filters={filters} empty="No forecast was collected yet." />}
      {show === "calendar" && (
        <>
          <Notice>Eid, Durga Puja and Ramadan follow the moon. A day near a date that is only expected says “Confirmed: No”; it changes by itself when the date is confirmed. Only the dates above filter this table.</Notice>
          <DataTable name="calendar" title="Calendar" filters={{ date_from: filters.date_from, date_to: filters.date_to }} />
        </>
      )}
      {show !== "calendar" && <p className="text-sm text-ink-2"><a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="text-teal-800 underline">Weather data by Open-Meteo.com</a> (CC BY 4.0). Older days can come from NASA POWER.</p>}
    </Page>
  );
}
