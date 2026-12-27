import { ApiError, api, session } from "./api";

// Work of a salesman without internet. It waits on this phone and is sent, in order, when the internet is back. Every item
// carries its own key, so an item whose answer got lost is not booked twice. Nothing is dropped in silence: what the server
// refuses stays here with the server's words until the salesman removes it.
export type Item = { id: string; user: string; path: string; json: Record<string, unknown>; at: number; shop?: number; label: string; error?: string };
export const QUEUED = Symbol("queued");
const KEY = "ss_outbox", CHANGED = "ss-outbox";
const NO_SERVER = [502, 503, 504]; // the server sleeps or restarts

/** True when the request got no answer from our server, so the same work may be sent again later. */
export const isOffline = (e: unknown) => !(e instanceof ApiError) ? e instanceof TypeError : NO_SERVER.includes(e.status);

const all = (): Item[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Item[]; } catch { return []; }
};
function write(items: Item[]) {
  localStorage.setItem(KEY, JSON.stringify(items)); // a full phone throws here, and the form then shows the error
  window.dispatchEvent(new Event(CHANGED));
}
const mine = (i: Item) => i.user === session.me()?.user_id;

export const pending = (): Item[] => (typeof window === "undefined" ? [] : all().filter(mine));
export const removeItem = (id: string) => write(all().filter((i) => i.id !== id));
export function onOutbox(f: () => void) {
  window.addEventListener(CHANGED, f);
  return () => window.removeEventListener(CHANGED, f);
}

export function queue(path: string, json: Record<string, unknown>, about: { label: string; shop?: number; at?: number }) {
  write([...all(), { id: crypto.randomUUID(), user: session.me()?.user_id ?? "", path, json, at: about.at ?? Date.now(), label: about.label, shop: about.shop }]);
}

/** Send now. A salesman's work that finds no internet waits on the phone instead: then the answer is QUEUED. */
export async function send<T>(path: string, json: Record<string, unknown>, about: { label: string; shop?: number }): Promise<T | typeof QUEUED> {
  const field = path.startsWith("/field/sr/");
  // an older item goes first: a payment must not overtake the delivery it belongs to
  if (!field || !pending().some((i) => !i.error)) {
    try {
      return await api<T>(path, { method: "POST", json });
    } catch (e) {
      if (!field || !isOffline(e)) throw e;
    }
  }
  queue(path, json, about);
  void flush();
  return QUEUED;
}

let running: Promise<number> | null = null;
/** Send what waits, oldest first; returns how many were sent. Stops at the first one that finds no internet. */
export function flush(): Promise<number> {
  running ??= run().finally(() => { running = null; });
  return running;
}
async function run() {
  let sent = 0;
  for (let next = pending().find((i) => !i.error); next; next = pending().find((i) => !i.error)) {
    const item = next;
    try {
      await api(item.path, { method: "POST", json: item.json, headers: { "X-Ago-Seconds": String(Math.max(0, Math.round((Date.now() - item.at) / 1000))) } });
      removeItem(item.id);
      sent++;
    } catch (e) {
      if (isOffline(e) || (e instanceof ApiError && (e.status === 401 || e.status === 429 || e.status >= 500))) return sent;
      write(all().map((i) => (i.id === item.id ? { ...i, error: (e as Error).message } : i)));
    }
  }
  return sent;
}

/** Another try for an item the server refused. */
export function again(id: string) {
  write(all().map((i) => (i.id === id ? { ...i, error: undefined } : i)));
  return flush();
}

// ---------- the last answers of the field pages, to read without internet ----------
const COPY = "ss_copy:";
const kept = (path: string) => path.startsWith("/field/sr/") || path === "/shops/tasks";
const copyKey = (path: string) => `${COPY}${session.me()?.user_id}:${path}`;

export function keepCopy(path: string, data: unknown) {
  if (!kept(path)) return;
  try { localStorage.setItem(copyKey(path), JSON.stringify({ at: Date.now(), data })); } catch { /* a full phone: the page works, only without a copy */ }
}
/** Only a copy of the same day: yesterday's list of shops is wrong today. */
export function readCopy<T>(path: string, now = new Date()): { at: number; data: T } | null {
  if (!kept(path)) return null;
  const v = localStorage.getItem(copyKey(path));
  if (!v) return null;
  const c = JSON.parse(v) as { at: number; data: T };
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  return day(new Date(c.at)) === day(now) ? c : null;
}
export const clearCopies = () => Object.keys(localStorage).filter((k) => k.startsWith(COPY)).forEach((k) => localStorage.removeItem(k));
