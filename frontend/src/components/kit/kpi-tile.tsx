import { Icon } from "@/components/Icon";
import type { Status } from "@/lib/status";
import { StatusPill } from "./status-pill";

export type Delta = { text: string; dir: "up" | "down" | "same" };

/** One figure: a sentence-case label, the value in tabular figures, an optional comparison and status. */
export function KpiTile({ label, value, sub, delta, status }: { label: string; value: React.ReactNode; sub?: React.ReactNode; delta?: Delta | null; status?: Status | null }) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-white p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="text-[13px] font-medium text-slate-600">{label}</div>
        {status && <StatusPill status={status} />}
      </div>
      <div className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{value}</div>
      {delta && (
        <div className="mt-1 flex items-center gap-1 text-[13px] text-slate-600">
          <Icon name={delta.dir === "same" ? "minus" : delta.dir} className="h-3.5 w-3.5 shrink-0" />
          {delta.text}
        </div>
      )}
      {sub && <div className="mt-1 text-xs text-slate-600">{sub}</div>}
    </div>
  );
}
