export type Alert = {
  id: number; day: string; ts: string; kind: string; detail: Record<string, unknown>; seen_at: string | null; source_tag: string;
  sr: string | null; sr_phone: string | null; market: string | null; route: string | null;
};
export type AlertList = { unread: number; items: Alert[] };

/** The server's time of day, shown in Bangladesh time on any computer. */
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });

/** One plain sentence per alert, e.g. "Hasan, on the location, on time" (FR-CHK-03). A missing detail is left out. */
export function alertText(a: Pick<Alert, "kind" | "detail" | "sr" | "market">): string {
  const d = a.detail;
  const who = a.sr ?? "A salesman";
  const market = a.market ?? "the market";
  const visit = (word: string) => `${who}: ${word} visit${d.shop ? ` at ${d.shop}` : ""}${d.minutes != null ? `, ${d.minutes} min` : ""}${d.planned_min != null ? ` (planned ${d.planned_min})` : ""}`;
  switch (a.kind) {
    case "on_time_arrival": return `${who}, on the location, on time`;
    case "late_arrival": return `${who} arrived late${d.minutes_late != null ? ` by ${d.minutes_late} min` : ""} at ${market}`;
    case "geofence_exit": return `${who} left ${market}${d.returned_at ? `, back at ${clock(String(d.returned_at))}` : ""}`;
    case "work_ended": return `${who} finished work${d.resumed_at ? `, started again at ${clock(String(d.resumed_at))}` : ""}`;
    case "visit_short": return visit("short");
    case "visit_long": return visit("long");
    case "failed_push": return `${who} tried to push ${d.count ?? "some"} product${d.count === 1 ? "" : "s"} and could not`;
    case "high_wastage": return `High wastage in production${d.pct != null ? `: ${d.pct}%` : ""}`;
    case "problem_report": return `${who} reports a problem (${String(d.what ?? "other")})${d.note ? `: ${d.note}` : ""}`;
    case "phone_incident": return `${who}: phone or network problem (${d.what ?? "other"})${d.note ? `: ${d.note}` : ""}`;
    case "shop_request": return `${d.shop ?? "A shop"} asks to join`;
    default: return a.kind.replaceAll("_", " ");
  }
}

/** Problems are red; an on-time arrival and the end of work are not problems (NFR-08). */
export const isProblem = (a: Pick<Alert, "kind">) => a.kind !== "on_time_arrival" && a.kind !== "work_ended" && a.kind !== "shop_request";

export const newestId = (items: Pick<Alert, "id">[]) => items.reduce((m, a) => Math.max(m, a.id), 0);

/** On-time arrivals that came in after `lastId`, oldest first. null = first load: nothing pops up, the badge shows the rest. */
export function newArrivals(items: Alert[], lastId: number | null): Alert[] {
  if (lastId === null) return [];
  return items.filter((a) => a.id > lastId && a.kind === "on_time_arrival" && !a.seen_at).sort((a, b) => a.id - b.id);
}

export const badge = (unread: number) => (unread > 99 ? "99+" : String(unread));
