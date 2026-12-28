"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "./api";
import { clearCopies, isOffline, keepCopy, readCopy } from "./outbox";

// In-memory cache shared across pages: a page opened again shows its last data at once, then refreshes.
const cache = new Map<string, unknown>();

export function clearCache() {
  cache.clear();
  clearCopies();
}

export function useApi<T>(path: string | null) {
  // Data is stored with the path it belongs to, so a changed path never returns the previous path's data.
  const [got, setGot] = useState<{ path: string; data: T; copyOf?: number } | null>(null);
  const [error, setError] = useState<{ path: string; message: string; status: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoading(true);
    const kept = () => readCopy<T>(path); // the salesman goes on with the copy on the phone
    const show = (old: { at: number; data: T } | null) => { if (live && old) { setGot({ path, data: old.data, copyOf: old.at }); setError(null); } return !!old; };
    api<T>(path, { onWait: () => show(kept()) })
      .then((d) => {
        cache.set(path, d);
        keepCopy(path, d);
        if (live) { setGot({ path, data: d }); setError(null); }
      })
      .catch((e: Error) => {
        if (!live || (isOffline(e) && show(kept()))) return;
        setError({ path, message: e.message, status: e instanceof ApiError ? e.status : 0 });
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [path, tick]);

  const reload = useCallback(() => {
    if (path) cache.delete(path);
    setTick((t) => t + 1);
  }, [path]);

  const data = !path ? undefined : got?.path === path ? got.data : (cache.get(path) as T | undefined);
  const err = error?.path === path ? error : null;
  // copyOf: when the shown copy was made, if there is no internet
  // notFound: the API has no results yet for this company (404), shown as an empty state, not an error
  return { data, error: err && err.status !== 404 ? err.message : null, notFound: err?.status === 404, loading, reload, copyOf: got?.path === path ? got.copyOf : undefined };
}

/** Asks again every `ms` while the page is on the screen, and at once when the person comes back to it. */
export function useRefresh(ms: number, ...reloads: (() => void)[]) {
  const all = useRef(reloads);
  useEffect(() => { all.current = reloads; });
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible") all.current.forEach((f) => f()); };
    const id = setInterval(go, ms);
    document.addEventListener("visibilitychange", go);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", go); };
  }, [ms]);
}
export const ORDERS_MS = 10_000; // orders of the other side appear within this time
