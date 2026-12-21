"use client";
import Link from "next/link";
import { useEffect } from "react";
import { activityItems } from "@/lib/activity";
import type { AlertList } from "@/lib/alerts";
import { useApi } from "@/lib/useApi";
import { AnimatedList } from "./fx/animated-list";
import { Icon } from "./Icon";
import { Skeleton } from "./kit/skeleton";

/** The newest alerts, refreshed every minute while the tab is visible. */
export function ActivityFeed({ className = "" }: { className?: string }) {
  const { data, error, reload } = useApi<AlertList>("/alerts?limit=20");
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) reload(); }, 60_000);
    return () => clearInterval(t);
  }, [reload]);
  const items = activityItems(data);
  return (
    <section aria-labelledby="activity-title" data-testid="activity" className={`min-w-0 rounded-2xl border border-hairline bg-surface p-5 shadow-card ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="activity-title" className="font-display text-[17px] font-bold text-ink">Live activity</h2>
        <Link href="/company/alerts" className="inline-flex min-h-11 items-center text-sm font-medium text-ink underline">View all</Link>
      </div>
      {error && !data ? <p role="alert" className="mt-2 text-sm text-ink-2">Could not load activity. <button type="button" className="min-h-11 font-medium text-ink underline" onClick={reload}>Try again</button></p>
        : !data ? <Skeleton className="mt-2 min-h-28 rounded-xl" />
        : items.length === 0 ? <p className="mt-2 text-ink-3">Nothing yet today.</p>
        : (
          <AnimatedList className="mt-2 max-h-72 divide-y divide-hairline overflow-hidden">
            {items.map((a) => (
              <div key={a.id} className="flex items-start gap-2.5 py-2.5">
                <Icon name={a.problem ? "alert" : "check"} className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 text-[14px] text-ink">{a.text}</span>
                <span className="font-mono text-[13px] text-ink-3">{a.time}</span>
              </div>
            ))}
          </AnimatedList>
        )}
    </section>
  );
}
