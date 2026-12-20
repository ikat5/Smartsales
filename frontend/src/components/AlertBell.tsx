"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { alertText, badge, clock, isProblem, newArrivals, newestId, type AlertList } from "@/lib/alerts";
import { api } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { Icon } from "./Icon";
import { Popover, PopoverContent, PopoverTrigger } from "./kit/popover";
import { TagBadge } from "./Tag";

const POLL_MS = 30_000;
const TOAST_MS = 10_000;

/** Management's bell: red badge with the unread count, the newest alerts, and a toast when an SR arrives on time. */
export function AlertBell() {
  const { data, error, reload } = useApi<AlertList>("/alerts?limit=20");
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const lastId = useRef<number | null>(null);

  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) reload(); }, POLL_MS);
    return () => clearInterval(t);
  }, [reload]);

  useEffect(() => {
    if (!data) return;
    for (const a of newArrivals(data.items, lastId.current)) toast.success(alertText(a), { id: `alert-${a.id}`, duration: TOAST_MS, testId: "alert-toast" });
    lastId.current = Math.max(lastId.current ?? 0, newestId(data.items));
  }, [data]);

  async function markSeen(body: { ids: number[] } | { up_to_id: number }) {
    try {
      await api("/alerts/seen", { method: "POST", json: body });
      setFailed(null);
      reload();
    } catch (e) {
      setFailed((e as Error).message);
    }
  }

  const unread = data?.unread ?? 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={unread ? `Alerts, ${unread} unread` : "Alerts"} data-testid="alert-bell" className="relative grid h-11 w-11 place-items-center rounded-lg text-slate-700 ring-1 ring-line transition-colors duration-150 hover:bg-slate-50">
        <Icon name="bell" className="h-5 w-5" />
        {/* The count never animates: it is a fact, not a decoration (NFR-08). */}
        {unread > 0 && <span data-testid="alert-badge" className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-problem-700 px-1 text-center text-xs font-semibold leading-5 tabular-nums text-white">{badge(unread)}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" data-testid="alert-panel" className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 p-0">
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2 text-sm">
          <span className="font-semibold text-slate-900">Alerts</span>
          {unread > 0 && data && <button type="button" className="min-h-11 px-1 text-brand-700 hover:underline" onClick={() => markSeen({ up_to_id: newestId(data.items) })}>Mark all as read</button>}
        </div>
        {(failed ?? error) && <p role="alert" className="px-3 py-2 text-sm text-problem-700">{failed ?? error}</p>}
        {!data && !error && <p className="px-3 py-4 text-sm text-slate-600">Loading…</p>}
        {data?.items.length === 0 && <p className="px-3 py-4 text-sm text-slate-600">No alerts yet. Late arrivals and short visits show up here.</p>}
        <ul className="max-h-80 divide-y divide-line overflow-y-auto">
          {data?.items.map((a) => (
            <li key={a.id} className={`flex gap-2.5 px-3 py-2.5 text-sm ${a.seen_at ? "text-slate-600" : "text-slate-900"}`}>
              <Icon name={isProblem(a) ? "alert" : "check"} className={`mt-0.5 h-4 w-4 shrink-0 ${a.seen_at ? "text-slate-400" : isProblem(a) ? "text-problem-700" : "text-good-700"}`} />
              <div className="min-w-0 flex-1">
                <div>{alertText(a)}<TagBadge tag={a.source_tag} source="alerts" date={a.ts} /></div>
                <div className="text-xs text-slate-600">{shortDate(a.day)}, {clock(a.ts)}</div>
              </div>
              {!a.seen_at && <button type="button" className="min-h-11 shrink-0 self-start px-1 text-xs text-brand-700 hover:underline" onClick={() => markSeen({ ids: [a.id] })}>Mark read</button>}
            </li>
          ))}
        </ul>
        <Link href="/company/alerts" onClick={() => setOpen(false)} className="block border-t border-line px-3 py-3 text-center text-sm text-brand-700 hover:underline">See all alerts</Link>
      </PopoverContent>
    </Popover>
  );
}
