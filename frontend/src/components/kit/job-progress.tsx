"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { stageProgress } from "@/lib/upload";

const TONE = { busy: ["clock", "text-ink-2"], done: ["check", "text-good-700"], failed: ["alert", "text-problem-700"] } as const;

/**
 * One line for a job: the words say the state, the icon and colour repeat it, and a running job shows how long it has taken.
 * `value` (0 to 1) adds a bar only when the caller knows real progress, such as stages finished; the server reports no percentage, so none is faked.
 */
export function JobProgress({ tone, children, testId, value, label = "Progress" }: { tone: keyof typeof TONE; children: React.ReactNode; testId?: string; value?: number | null; label?: string }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (tone !== "busy") return;
    const t = setInterval(() => setSec((s) => s + 1), 1000);
    return () => { clearInterval(t); setSec(0); };
  }, [tone]);
  const [icon, cls] = TONE[tone];
  const bar = value == null ? null : stageProgress(value);
  return (
    <div className="space-y-2">
      <p className={`flex items-start gap-2 text-sm ${cls}`} role={tone === "failed" ? "alert" : "status"}>
        <Icon name={icon} className="mt-0.5 h-4 w-4 shrink-0" />
        <span data-testid={testId}>{children}</span>
        {tone === "busy" && <span aria-hidden className="ml-auto shrink-0 font-mono tabular-nums text-ink-2">{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}</span>}
      </p>
      {bar && (
        <div className="flex items-center gap-3">
          <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={bar.pct} className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle">
            <div className="h-full origin-left rounded-full bg-ink transition-transform duration-300 ease-(--ease-out)" style={{ transform: `scaleX(${bar.scale})` }} />
          </div>
          <span aria-hidden className="w-10 shrink-0 text-right font-mono text-xs tabular-nums text-ink-2">{bar.pct}%</span>
        </div>
      )}
    </div>
  );
}
