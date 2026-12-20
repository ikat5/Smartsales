import { translate, type Lang } from "./i18n";

// The dealer's order inbox (B4). The server groups the orders; the dealer is known from the login, never sent.
export type InboxLine = { product: string; qty: number; unit_price: number; total: number };
export type InboxOrder = {
  id: number; order_no: string; status: string; delivery_day: string; shop: string; owner_name: string | null; phone: string | null;
  market: string | null; route: string | null; lines: InboxLine[]; total: number;
};
export type InboxRoute = { id: number | null; name: string | null; orders: InboxOrder[] };
export type InboxMarket = { id: number | null; name: string | null; routes: InboxRoute[] };
export type Inbox = { day: string; count: number; total: number; markets: InboxMarket[] };

/** A calendar day as the date box gives it, e.g. 2027-03-02; a half-typed or impossible day is not one. */
export function isDay(s: string) {
  const d = new Date(s + "T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s); // 02-30 rolls over to 03-02
}

/** No day asks for the default, tomorrow, which the server works out from Bangladesh time. */
export const inboxPath = (day: string | null) => (day && isDay(day) ? `/trade/inbox?day=${day}` : "/trade/inbox");

/** Every order in the order of the screen, so the printed pages follow the lists: market, then route. */
export const ordersOf = (inbox: Inbox): InboxOrder[] => inbox.markets.flatMap((m) => m.routes.flatMap((r) => r.orders));

/** The orders to print: all of them, or only the one asked for. */
export const toPrint = (inbox: Inbox, only: number | null) => ordersOf(inbox).filter((o) => only === null || o.id === only);

/** Today's date in Bangladesh, as the date box writes it. */
export const dhakaToday = (now = new Date()) => now.toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" });

/** A day in words next to the native date box, which shows the browser's own format: "Tomorrow, Mon 21 Dec", "আগামীকাল, সোম ২১ ডিসেম্বর". */
export function readableDay(day: string, today: string, lang: Lang): string {
  if (!isDay(day) || !isDay(today)) return "";
  const date = new Date(day + "T00:00:00Z").toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { weekday: "short", day: "numeric", month: lang === "bn" ? "long" : "short", timeZone: "UTC" });
  const gap = Math.round((Date.parse(day) - Date.parse(today)) / 864e5);
  const word = ({ [-1]: "dayYesterday", 0: "dayToday", 1: "dayTomorrow" } as const)[gap as -1 | 0 | 1];
  return word ? `${translate(lang, word)}, ${date}` : date;
}
