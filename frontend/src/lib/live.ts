// The dealer's live view (GET /trade/dealer/live): types and the plain words for each state.
import type { Key } from "./i18n";
import type { RouteMap } from "./routeMap";
import { fc } from "./supply";
import type { Status } from "./status";

export type LiveState = "off" | "not_started" | "online" | "no_contact" | "finished";
export type LiveMan = {
  id: number; name: string; phone: string | null; market: string | null; state: LiveState; checked_in_at: string | null; ended_at: string | null;
  last_at: string | null; lon: number | null; lat: number | null; accuracy: number | null; heading: number | null; speed: number | null; source_tag: string | null;
  seen_at: string | null; waiting: number | null; refused: number | null; shops: number; done: number; next_shop: string | null; sold?: number; collected?: number; doubtful?: number;
  day?: { state: import("./dealerDay").DayState; leave: string | null; orders: number; deliveries: number; delivered_qty: number; delivered_amount: number; returns: number };
  stops?: LiveStop[];
};
export type LiveStop = {
  id: number; name: string; lon: number | null; lat: number | null; done: boolean; owed?: number; promised_day?: string | null; pending?: number; pending_qty?: number;
  next_delivery?: string | null; last_delivery?: string | null; last_payment?: string | null; last_order?: string | null;
};
export type Live = { at: string; no_contact_min: number; office?: { name: string; lon: number; lat: number } | null; salesmen: LiveMan[] };
export type LiveDay = { salesman: LiveMan; map: RouteMap; emergencies?: import("./emergency").Emergency[]; goods?: import("./dealerOps").GoodsOfDay[] };

export const LIVE_STATE: Record<LiveState, { label: Key; status: Status }> = {
  online: { label: "liveOnline", status: "good" }, no_contact: { label: "liveNoContact", status: "problem" }, not_started: { label: "liveNotStarted", status: "watch" },
  finished: { label: "liveFinished", status: "good" }, off: { label: "liveOff", status: "watch" },
};
/** The WhatsApp chat with a phone number of Bangladesh, written with or without the country code. */
export const whatsApp = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "880")}`;
export const minutesSince = (iso: string, now: string | number) => Math.max(0, Math.floor((new Date(now).getTime() - new Date(iso).getTime()) / 60_000));

/** Who has a known place today. `old`: the place is not from now, so the map shows it in grey. */
export const livePoints = (men: LiveMan[]) => fc(men.filter((m) => m.lon != null && m.lat != null).map((m) => ({
  type: "Feature", geometry: { type: "Point", coordinates: [m.lon!, m.lat!] }, properties: { id: m.id, name: m.name, old: m.state === "online" ? 0 : 1 } })));

/** The shops of all routes: visited or not. Shops without a place are left out. */
export const stopPoints = (men: LiveMan[]) => fc(men.flatMap((m) => (m.stops ?? []).filter((s) => s.lon != null && s.lat != null).map((s) => ({
  type: "Feature", geometry: { type: "Point", coordinates: [s.lon!, s.lat!] }, properties: { id: m.id, name: s.name, done: s.done ? 1 : 0 } }))));
