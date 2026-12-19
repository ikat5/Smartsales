"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { alertText, badge, clock, isProblem, newArrivals, newestId, type Alert, type AlertList } from "@/lib/alerts";
import { api } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { Icon } from "./Icon";
import { TagBadge } from "./Tag";

const POLL_MS = 30_000;
const TOAST_MS = 10_000;

/** Management's bell: red badge with the unread count, the newest alerts, and a pop-up when an SR arrives on time. */
export function AlertBell() {
  const { data, error, reload } = useApi<AlertList>("/alerts?limit=20");
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState<Alert[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const lastId = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) reload(); }, POLL_MS);
    return () => clearInterval(t);
  }, [reload]);

  useEffect(() => {
    if (!data) return;
    const arrived = newArrivals(data.items, lastId.current);
    lastId.current = Math.max(lastId.current ?? 0, newestId(data.items));
    if (arrived.length) setToasts((old) => [...old, ...arrived].slice(-3));
  }, [data]);

  useEffect(() => {
    if (!toasts.length) return;
    const t = setTimeout(() => setToasts((old) => old.slice(1)), TOAST_MS);
    return () => clearTimeout(t);
  }, [toasts]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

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
    <div className="sm:relative" ref={box}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={unread ? `Alerts, ${unread} unread` : "Alerts"} data-testid="alert-bell" className="relative grid h-9 w-9 place-items-center rounded-lg text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
        <Icon name="bell" className="h-5 w-5" />
        {unread > 0 && <span data-testid="alert-badge" className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-semibold leading-5 text-white">{badge(unread)}</span>}
      </button>
      {open && (
        <div className="absolute inset-x-3 top-full z-50 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg sm:inset-x-auto sm:right-0 sm:mt-2 sm:w-96" data-testid="alert-panel">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-sm">
            <span className="font-semibold text-slate-900">Alerts</span>
            {unread > 0 && data && <button className="text-teal-800 hover:underline" onClick={() => markSeen({ up_to_id: newestId(data.items) })}>Mark all as read</button>}
          </div>
          {(failed ?? error) && <p role="alert" className="px-3 py-2 text-sm text-rose-800">{failed ?? error}</p>}
          {!data && !error && <p className="px-3 py-4 text-sm text-slate-500">Loading…</p>}
          {data?.items.length === 0 && <p className="px-3 py-4 text-sm text-slate-500">No alerts yet.</p>}
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {data?.items.map((a) => (
              <li key={a.id} className={`flex gap-2.5 px-3 py-2.5 text-sm ${a.seen_at ? "text-slate-500" : "text-slate-900"}`}>
                <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.seen_at ? "bg-slate-300" : isProblem(a) ? "bg-red-600" : "bg-emerald-600"}`} />
                <div className="min-w-0 flex-1">
                  <div>{alertText(a)}<TagBadge tag={a.source_tag} source="alerts" date={a.ts} /></div>
                  <div className="text-xs text-slate-500">{shortDate(a.day)}, {clock(a.ts)}</div>
                </div>
                {!a.seen_at && <button className="shrink-0 self-start text-xs text-teal-800 hover:underline" onClick={() => markSeen({ ids: [a.id] })}>Mark read</button>}
              </li>
            ))}
          </ul>
          <Link href="/company/alerts" onClick={() => setOpen(false)} className="block border-t border-slate-100 px-3 py-2 text-center text-sm text-teal-800 hover:underline">See all alerts</Link>
        </div>
      )}
      {toasts.length > 0 && createPortal(
        <div className="fixed inset-x-3 bottom-3 z-50 space-y-2 sm:left-auto sm:w-80" role="status">
          {toasts.map((a) => (
            <div key={a.id} data-testid="alert-toast" className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-white p-3 text-sm text-slate-900 shadow-lg">
              <span className="text-emerald-700"><Icon name="check" className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">{alertText(a)}</span>
              <button className="px-1 text-slate-500 hover:text-slate-900" aria-label="Close" onClick={() => setToasts((old) => old.filter((t) => t.id !== a.id))}>×</button>
            </div>
          ))}
        </div>, document.body)}
    </div>
  );
}
