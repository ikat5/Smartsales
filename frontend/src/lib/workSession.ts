// Was the work of today cut off (dead phone, killed app)? In a browser the page itself is the tracking, so a gap in its signs of life tells it.
const ALIVE = "ss_alive", GAP_MS = 5 * 60_000;
type Kept = Pick<Storage, "getItem" | "setItem">;

export const markAlive = (s: Kept, now: number) => s.setItem(ALIVE, String(now));
/** The Android app tracks without the page, so there only the app itself knows (`?resumed=1`). Ask while the server says that work is open. */
export function wasInterrupted(s: Kept, search: string, app: boolean, now: number): boolean {
  if (app) return new URLSearchParams(search).get("resumed") === "1";
  const last = Number(s.getItem(ALIVE));
  return last > 0 && now - last > GAP_MS && new Date(last + 6 * 3_600_000).toISOString().slice(0, 10) === new Date(now + 6 * 3_600_000).toISOString().slice(0, 10); // the same day in Bangladesh
}
