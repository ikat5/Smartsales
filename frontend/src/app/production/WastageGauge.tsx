import { TagBadge } from "@/components/Tag";
import { Term } from "@/components/kit/term";
import { StatusPill } from "@/components/kit/status-pill";
import { num, pct } from "@/lib/format";
import { wastageVerdict } from "@/lib/wastage";

const FILL = { good: "bg-good-700", watch: "bg-watch-700", problem: "bg-problem-600" } as const;

/** Wastage as a number, a bar against the limit, a word and a sentence. The limit comes from the API (`threshold_pct`). */
export function WastageGauge({ inputKg, outputKg, thresholdPct, thresholdTag, tag }: { inputKg: number; outputKg: number; thresholdPct?: number; thresholdTag?: string; tag: string }) {
  const v = wastageVerdict(inputKg, outputKg, thresholdPct);
  const wastedKg = v.pct == null ? null : Math.round((inputKg - outputKg) * 1000) / 1000;
  const top = Math.max((thresholdPct ?? 0) * 2, v.pct ?? 0, 1); // bar runs to twice the limit so the limit line is never at the edge
  const at = (x: number) => `${Math.min(100, (x / top) * 100)}%`;
  return (
    <div className="col-span-2 rounded-2xl border border-line bg-white p-4 shadow-card" data-testid="wastage-gauge">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-medium text-slate-700"><Term word="Wastage" /></span>
        <span className="text-3xl font-semibold tabular-nums text-slate-900" data-testid="wastage-pct">{pct(v.pct)}</span>
        {v.status && v.word && <StatusPill status={v.status} label={v.word} testId="wastage-status" />}
        <span className="text-sm text-slate-700">
          <span data-testid="wastage-kg">{num(wastedKg, 2)} kg</span> <TagBadge tag={tag} />
        </span>
      </div>
      {v.status && v.pct != null && thresholdPct != null && (
        <div
          role="meter"
          aria-label="Wastage against the limit"
          aria-valuemin={0}
          aria-valuemax={top}
          aria-valuenow={Math.min(v.pct, top)}
          aria-valuetext={v.sentence}
          className="relative mt-4 h-3 rounded-full bg-slate-100"
        >
          <div className={`h-full rounded-full ${FILL[v.status]}`} style={{ width: at(v.pct) }} />
          <div className="absolute -top-1 h-5 w-0.5 bg-slate-900" style={{ left: at(thresholdPct) }} />
          <span className="absolute top-5 -translate-x-1/2 whitespace-nowrap text-xs text-slate-700" style={{ left: at(thresholdPct) }}>
            {pct(thresholdPct)} limit
          </span>
        </div>
      )}
      <p className={`text-[15px] text-slate-800 ${v.status ? "mt-9" : "mt-2"}`}>{v.sentence}{thresholdTag && thresholdPct != null && <TagBadge tag={thresholdTag} />}</p>
    </div>
  );
}
