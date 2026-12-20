import { Icon } from "@/components/Icon";

export type MapKey = { color: string; label: string; shape?: "dot" | "line" | "ring" | "area" | "factory"; dashed?: boolean; problem?: boolean };

function Swatch({ i }: { i: MapKey }) {
  const shape = i.shape ?? (i.dashed ? "line" : "dot");
  if (shape === "line") return <span aria-hidden className={`inline-block w-5 border-t-[3px] ${i.dashed ? "border-dashed" : "border-solid"}`} style={{ borderColor: i.color }} />;
  if (shape === "factory") return <span aria-hidden className="inline-grid h-4 w-4 place-items-center rounded-sm text-white" style={{ background: i.color }}><Icon name="building" className="h-3 w-3" /></span>;
  if (shape === "area") return <span aria-hidden className="inline-block h-3 w-5 rounded-sm" style={{ background: i.color }} />;
  if (shape === "ring") return <span aria-hidden className="inline-block h-3.5 w-3.5 rounded-full border-[3px] bg-slate-900" style={{ borderColor: i.color }} />;
  return <span aria-hidden className="inline-block h-3 w-3 rounded-full ring-1 ring-white" style={{ background: i.color }} />;
}

/**
 * Always visible under a map, in words (never a colour-only key). Problems are red with an icon and the word "Problem" (NFR-08).
 */
export function MapLegend({ title = "Map key", items }: { title?: string; items: MapKey[] }) {
  return (
    <section aria-label={title} className="mt-2 rounded-lg border border-line bg-slate-50 px-3 py-2" data-testid="map-legend">
      <h3 className="text-[13px] font-semibold text-slate-800">{title}</h3>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-slate-700">
        {items.map((i, idx) => (
          <li key={`${i.label}-${idx}`} className="inline-flex items-center gap-1.5">
            <Swatch i={i} />
            {i.problem && <Icon name="alert" className="h-3.5 w-3.5 shrink-0 text-problem-700" />}
            {i.problem && <span className="font-semibold text-problem-700">Problem:</span>}
            {i.label}
          </li>
        ))}
      </ul>
    </section>
  );
}
