"use client";
import { TagBadge } from "@/components/Tag";
import { Card, Details, Table } from "@/components/ui";
import type { ChartTheme } from "@/lib/chartTheme";

export type ChartKey = { color: string; label: string; kind?: "line" | "dashed" | "band" };

/** Shared recharts props: hairline grid, 12 px quiet axis text, no tick marks, raised tooltip. */
export const grid = (ct: ChartTheme) => ({ stroke: ct.grid, strokeWidth: 1, vertical: false }) as const;
export const axis = (ct: ChartTheme) => ({ tick: { fontSize: 12, fill: ct.axis }, tickLine: false, axisLine: { stroke: ct.grid } }) as const;
export const tooltip = (ct: ChartTheme) => ({
  contentStyle: { background: ct.tooltipBg, border: `1px solid ${ct.tooltipBorder}`, borderRadius: 12, color: ct.text, fontSize: 13 },
  labelStyle: { color: ct.text },
  cursor: { stroke: ct.crosshair, strokeWidth: 1 },
});

type EndLabelProps = { x?: number | string; y?: number | string; index?: number };
/** `label` for a recharts Line: names the line at its last point (index `last`) in text colour, so no legend lookup is needed. */
export const endLabel = (last: number, text: string, color: string) =>
  function EndLabel({ x, y, index }: EndLabelProps) {
    return index === last && x != null && y != null ? <text x={Number(x)} y={Number(y) - 10} textAnchor="end" fontSize={12} fontWeight={600} fill={color}>{text}</text> : <g />;
  };

function Key({ k }: { k: ChartKey }) {
  const mark = k.kind === "band" ? <span aria-hidden className="inline-block h-3 w-5 rounded-sm" style={{ background: k.color, opacity: 0.25 }} />
    : <span aria-hidden className={`inline-block w-5 border-t-[3px] ${k.kind === "dashed" ? "border-dashed" : "border-solid"}`} style={{ borderColor: k.color }} />;
  return <li className="inline-flex items-center gap-1.5">{mark}{k.label}</li>;
}

/**
 * Every chart sits in one: title, the answer in a sentence above the plot, a key in words, the source badge,
 * a text alternative (`alt`, plus an optional table of the numbers) and an empty state with the next step.
 */
export function ChartFrame({ title, answer, tag, source, date, legend, alt, empty, table, note, height = "h-72", testId, children }: {
  title: React.ReactNode; answer?: React.ReactNode; tag?: string | null; source?: string; date?: string | null;
  legend?: ChartKey[]; alt: string; empty?: React.ReactNode; table?: React.ComponentProps<typeof Table>; note?: React.ReactNode;
  height?: string; testId?: string; children: React.ReactNode;
}) {
  return (
    <Card title={title} aside={<TagBadge tag={tag} source={source} date={date} />}>
      {answer && <p className="mb-3 max-w-[70ch] text-pretty text-[15px] font-medium text-ink" data-testid="chart-answer">{answer}</p>}
      {!empty && !!legend?.length && <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2" aria-label="Chart key">{legend.map((k) => <Key key={k.label} k={k} />)}</ul>}
      {empty
        ? <div className="grid h-40 place-items-center rounded-xl border border-dashed border-hairline-strong px-4 text-center text-[15px] text-ink-2" data-testid="chart-empty">{empty}</div>
        : <div role="img" aria-label={alt} className={`${height} w-full`} data-testid={testId}>{children}</div>}
      {table && !empty && <div className="mt-3"><Details summary="See these numbers in a table"><Table {...table} /></Details></div>}
      {note && <p className="mt-2 text-[13px] text-ink-3">{note}</p>}
    </Card>
  );
}
