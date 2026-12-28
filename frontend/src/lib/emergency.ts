// Emergencies of salesmen: the shapes of /trade/emergencies and /field/sr/emergencies, and the rules of their forms.
import type { Key } from "./i18n";
import { parseAmount } from "./delivery";
import { parseQty } from "./order";
import type { Photo } from "./shop";
import type { Status } from "./status";

export const TYPES = ["breakdown", "accident", "tyre", "engine", "fuel", "vehicle", "road", "personal", "other"] as const;
export type EmType = (typeof TYPES)[number];
export const STATUSES = ["reported", "dealer_notified", "under_review", "assistance_arranged", "route_reassigned", "resolved"] as const;
export type EmStatus = (typeof STATUSES)[number];
export const NEEDS = ["none", "help", "vehicle"] as const;
export type Needs = (typeof NEEDS)[number];

export type Emergency = {
  id: number; day: string; type: EmType; note: string | null; lon: number | null; lat: number | null; accuracy_m: number | null; reported_at: string; can_continue: boolean | null; needs: Needs; status: EmStatus;
  end_status: string | null; resolution: string | null; salesman_id: number; salesman: string; phone: string | null; dealer: string | null; market: string | null; affected: number; paused: boolean;
  response_min: number | null; resolution_min: number | null; source_tag: string;
};
export type Held = { goods: { product_id: number; name: string; qty: number }[]; cash: number };
export type Transfer = {
  id: number; emergency_id: number; giver: string; taker: string; lines: { product_id: number; name: string; qty: number }[]; cash: number; status: "asked" | "confirmed" | "refused"; note: string | null;
};
export type EmergencyDetail = Emergency & {
  shops: { id: number; name: string; phone: string | null; salesman_id: number | null; salesman: string | null; visited: boolean; deliveries: number }[];
  events: { at: string; role: string; by: string | null; action: string; note: string | null; to: string | null }[];
  photos: Photo[]; team: { id: number; name: string; shops: number; checked_in: boolean }[]; holds: Held; transfers: Transfer[];
};
export type EmergencyList = { rows: Emergency[]; open: number; response_min: number | null; resolution_min: number | null };
export type MyEmergencies = {
  reports: (Emergency & { answers: { at: string; action: string; note: string | null }[] })[]; transfers: Transfer[]; given: Transfer[]; team: { id: number; name: string }[]; holds: Held;
};

export const emTone = (s: EmStatus): Status => (s === "resolved" ? "good" : s === "assistance_arranged" || s === "route_reassigned" ? "watch" : "problem");
export const reportProblem = (type: EmType, note: string): Key | null => (type === "other" && !note.trim() ? "probNeed" : null);

/** The shops that can still go to another salesman. */
export const movable = (e: Pick<EmergencyDetail, "shops" | "salesman_id">) => e.shops.filter((s) => s.salesman_id === e.salesman_id && !s.visited);

/** What is handed over, or what is wrong with it. The server checks it against the books again. */
export function handOver(held: Held, typed: Record<number, string>, cash: string): { lines: { product_id: number; qty: number }[]; cash: number } | Key {
  const money = cash.trim() ? parseAmount(cash) : 0;
  const lines = held.goods.map((g) => ({ product_id: g.product_id, qty: parseQty(typed[g.product_id] ?? "") })).filter((l) => l.qty > 0);
  if (typeof money !== "number" || (!lines.length && !money)) return "emNothing";
  if (money > held.cash || lines.some((l) => l.qty > held.goods.find((g) => g.product_id === l.product_id)!.qty)) return "emTooMuch";
  return { lines, cash: money };
}

/** A small picture as text, so that it waits on the phone with the report when there is no internet. */
export const asText = (b: Blob) => new Promise<string>((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => fail(new Error("photo"));
  r.readAsDataURL(b);
});
