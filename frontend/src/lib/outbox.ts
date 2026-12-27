import { ApiError, api, session } from "./api";
import { hasJournal, loadJournal, saveJournal } from "./journal";

// Work of a salesman without internet. It waits on this phone and is sent, in order, when the internet is back. Every item
// carries its own key, so an item whose answer got lost is not booked twice. Nothing is dropped in silence: what the server
// refuses stays here with the server's words until the salesman removes it.
export type Item = { id: string; user: string; path: string; json: Record<string, unknown>; at: number; shop?: number; label: string; error?: string; faults?: number };
export const QUEUED = Symbol("queued");
const KEY = "ss_outbox", CHANGED = "ss-outbox";
const NO_SERVER = [502, 503, 504]; // the server sleeps or restarts

/** True when the request got no answer from our server, so the same work may be sent again later. */
export const isOffline = (e: unknown) => !(e instanceof ApiError) ? e instanceof TypeError : NO_SERVER.includes(e.status);

const all = (): Item[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Item[]; } catch { return []; }
};
let last: Promise<void> = Promise.resolve(); // writes to the disk go one after the other
/** Resolves when the list is safely on the phone's disk. */
function write(items: Item[]): Promise<void> {
  localStorage.setItem(KEY, JSON.stringify(items)); // a full phone throws here, and the form then shows the error
  window.dispatchEvent(new Event(CHANGED));
  if (hasJournal()) last = last.catch(() => undefined).then(() => saveJournal(items));
  return last;
}
const later = (p: Promise<void>) => void p.catch(() => undefined); // the item was sent or marked: the copy catches up with the next write
let ready: Promise<void> | null = null;
/** Once per start of the page: work that only the disk still knows comes back. Its key keeps a second sending harmless. */
export function restore(): Promise<void> {
  ready ??= (async () => {
    if (!hasJournal()) return;
    const kept = await loadJournal().catch(() => [] as Item[]), known = new Set(all().map((i) => i.id));
    const lost = kept.filter((i) => !known.has(i.id));
    if (lost.length) later(write([...all(), ...lost].sort((a, b) => a.at - b.at)));
  })();
  return ready;
}
const mine = (i: Item) => i.user === session.me()?.user_id;

export const pending = (): Item[] => (typeof window === "undefined" ? [] : all().filter(mine));
export const removeItem = (id: string) => later(write(all().filter((i) => i.id !== id)));
export function onOutbox(f: () => void) {
  window.addEventListener(CHANGED, f);
  return () => window.removeEventListener(CHANGED, f);
}

/** Keeps the work on this phone. Fails, and keeps nothing, when the phone cannot store it: the page must then not say "saved". */
export async function queue(path: string, json: Record<string, unknown>, about: { label: string; shop?: number; at?: number }): Promise<void> {
  await restore();
  const id = crypto.randomUUID();
  try {
    await write([...all(), { id, user: session.me()?.user_id ?? "", path, json, at: about.at ?? Date.now(), label: about.label, shop: about.shop }]);
  } catch (e) {
    removeItem(id);
    throw e;
  }
}

/** Send now. A salesman's work that finds no internet waits on the phone instead: then the answer is QUEUED. */
export async function send<T>(path: string, json: Record<string, unknown>, about: { label: string; shop?: number }): Promise<T | typeof QUEUED> {
  const field = path.startsWith("/field/sr/");
  if (field) await restore();
  // an older item goes first: a payment must not overtake the delivery it belongs to
  if (!field || !pending().some((i) => !i.error)) {
    try {
      return await api<T>(path, { method: "POST", json });
    } catch (e) {
      if (!field || !isOffline(e)) throw e;
    }
  }
  await queue(path, json, about);
  void flush();
  return QUEUED;
}

const SENT = "ss_sent", FAULTS = 5;
let misses = 0;
/** The time until the next try by itself: 15 s, then twice as long after each try without an answer, at most 5 minutes. */
export const retryMs = (n = misses) => Math.min(300_000, 15_000 * 2 ** n);
export const isSending = () => running !== null && pending().some((i) => !i.error);
/** When this phone last had nothing left to send, in ms; null when never. */
export const lastSent = () => Number((typeof window !== "undefined" && localStorage.getItem(`${SENT}:${session.me()?.user_id}`)) || 0) || null;

let running: Promise<number> | null = null;
/** Send what waits, oldest first; returns how many were sent. Stops at the first one that finds no internet. */
export function flush(): Promise<number> {
  running ??= restore().then(() => { window.dispatchEvent(new Event(CHANGED)); return run(); }).then((n) => {
    const left = pending();
    misses = n || !left.some((i) => !i.error) ? 0 : misses + 1;
    if (!left.length && navigator.onLine !== false) localStorage.setItem(`${SENT}:${session.me()?.user_id}`, String(Date.now()));
    return n;
  }).finally(() => { running = null; window.dispatchEvent(new Event(CHANGED)); });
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
      const status = e instanceof ApiError ? e.status : 0;
      if (isOffline(e) || status === 401 || status === 429) return sent;
      const faults = (item.faults ?? 0) + 1; // a fault inside our server: after some tries it must not hold up the work behind it
      const wait = status >= 500 && faults < FAULTS;
      later(write(all().map((i) => (i.id === item.id ? { ...i, faults, ...(wait ? {} : { error: (e as Error).message }) } : i))));
      if (wait) return sent;
    }
  }
  return sent;
}

/** Another try for an item the server refused. */
export function again(id: string) {
  later(write(all().map((i) => (i.id === id ? { ...i, error: undefined, faults: 0 } : i))));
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

let told = "";
/** Tells the server how much work still waits here, so the dealer knows that numbers may be incomplete. Only when it changed, or every 5 minutes. */
export async function tellWaiting(now = Date.now()): Promise<void> {
  const me = session.me();
  if (me?.role !== "sr") return;
  const refused = pending().filter((i) => i.error).length, json = { waiting: pending().length - refused, refused };
  const news = `${me.user_id} ${json.waiting} ${refused} ${Math.floor(now / 300_000)}`;
  if (news === told) return;
  told = news;
  await api("/field/sr/phone", { method: "POST", json }).catch(() => { told = ""; });
}
