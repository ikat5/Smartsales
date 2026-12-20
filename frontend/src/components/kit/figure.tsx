"use client";
import NumberFlow from "@number-flow/react";
import { figureFormat, figureText, type Unit } from "@/lib/figure";

export function Figure({
  value,
  unit,
  lang = "en",
  className = "",
}: {
  value: number | null;
  unit: Unit;
  lang?: "en" | "bn";
  className?: string;
}) {
  if (value == null || Number.isNaN(value)) {
    return <span className={`text-ink-3 ${className}`.trim()}>–</span>;
  }
  if (lang === "bn") {
    return (
      <span className={`font-mono tabular-nums ${className}`.trim()}>
        {figureText(value, unit, "bn")}
      </span>
    );
  }
  return (
    <NumberFlow
      value={value}
      locales="en-IN"
      respectMotionPreference
      {...figureFormat(unit)}
      className={`font-mono tabular-nums ${className}`.trim()}
    />
  );
}
