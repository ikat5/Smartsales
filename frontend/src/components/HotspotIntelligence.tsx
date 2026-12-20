import { TagBadge } from "@/components/Tag";
import { Card } from "@/components/ui";
import { num } from "@/lib/format";

export type Feature = { key: string; label: string; weight: number; share_pct: number; direction: "more" | "less"; in_top_places: number | null; why: string | null; source: string | null; tag: string };
export type Intelligence = { features: Feature[]; sales_used: boolean; method: string };
const human = (s: string) => s.replace(/_/g, " ");

/** Which facts make the hotspot score of this product, why each counts and what it adds in the top places. All values are the engine's own. */
export function HotspotIntelligence({ info, category, product, salesTag, salesBasis, children }: { info: Intelligence; category: string; product: string; salesTag?: string; salesBasis?: string; children?: React.ReactNode }) {
  const max = Math.max(...info.features.map((f) => Math.abs(f.in_top_places ?? 0)), 0.01);
  return (
    <Card title="Hotspot intelligence" aside={`${product}, category: ${human(category)}`}>
      <p className="mb-3 text-[13px] text-slate-600">What makes an area score high for this product.</p>
      <ul className="max-h-[520px] space-y-3 overflow-y-auto pr-1" data-testid="intelligence">
        {info.features.map((f) => (
          <li key={f.key} className="border-b border-slate-100 pb-3 text-[13px] last:border-0">
            <div className="flex items-baseline justify-between gap-2"><b className="text-slate-900">{f.label}</b><span className="shrink-0 tabular-nums text-slate-700">{num(f.share_pct)}% of the score</span></div>
            <p className={`mt-0.5 font-medium ${f.direction === "more" ? "text-good-700" : "text-problem-700"}`}>{f.direction === "more" ? "↑ More of it raises the potential" : "↓ More of it lowers the potential"}</p>
            {f.why && <p className="mt-0.5 text-slate-700">{f.why}</p>}
            {f.in_top_places != null && (
              <div className="mt-1 flex items-center gap-2 text-slate-600">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden><span className={`block h-full rounded-full ${f.in_top_places >= 0 ? "bg-emerald-600" : "bg-red-600"}`} style={{ width: `${(Math.abs(f.in_top_places) / max) * 100}%` }} /></span>
                <span className="tabular-nums">{f.in_top_places >= 0 ? "+" : "−"}{num(Math.abs(f.in_top_places), 2)} in the top places</span>
              </div>
            )}
            <p className="mt-0.5 text-slate-500">{f.source}<TagBadge tag={f.tag} source={f.source ?? undefined} /></p>
          </li>
        ))}
        <li className="text-[13px] text-slate-700">
          <b className="text-slate-900">Your sales history</b>{info.sales_used && <TagBadge tag={salesTag} source={salesBasis} />}
          <p>{info.sales_used ? `Used next to the potential (${salesBasis}): it ranks the top hotspots and finds opportunities, where potential is high and sales are low.` : "Not used yet: no sales are loaded."}</p>
        </li>
        <li className="text-[13px] text-slate-700"><b className="text-slate-900">Your dealers and factory</b><p>Not part of the score. They only tell how an opportunity could be supplied.</p></li>
      </ul>
      <p className="mt-3 text-xs text-slate-600">{info.method}</p>
      {children && <div className="mt-3">{children}</div>}
    </Card>
  );
}
