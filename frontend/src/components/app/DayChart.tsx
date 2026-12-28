"use client";
import { barHeight, type Bar } from "@/lib/pastDays";

/** Up to seven bars of one number; a tap on a bar shows its day and its value above. */
export function DayChart({ label, bars, value, onChange }: { label: string; bars: Bar[]; value: string | null; onChange: (key: string) => void }) {
  const top = Math.max(0, ...bars.map((b) => b.value)), now = bars.find((b) => b.key === value) ?? bars.at(-1);
  return (
    <div data-testid="day-chart">
      {now && <div aria-live="polite" data-testid="chart-now"><span className="ap-detail block">{now.title}</span><b className="ap-stat block">{now.text}</b></div>}
      <div className="ap-bars" role="group" aria-label={label}>
        {bars.map((b) => {
          const [a, c] = b.label.split("\n");
          return <button key={b.key} type="button" aria-pressed={b.key === now?.key} aria-label={`${b.title}: ${b.text}`} title={b.text} onClick={() => onChange(b.key)} data-testid="chart-bar"><span className="ap-bar"><i style={{ height: `${barHeight(b.value, top)}%` }} /></span><span>{a}</span>{c && <span>{c}</span>}</button>;
        })}
      </div>
    </div>
  );
}
