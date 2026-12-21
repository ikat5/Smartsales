import { alertText, clock, isProblem, type AlertList } from "@/lib/alerts";

export type ActivityItem = { id: number; text: string; time: string; problem: boolean };

/** The newest alerts first, for the live activity list. */
export function activityItems(list: AlertList | undefined, max = 8): ActivityItem[] {
  return [...(list?.items ?? [])]
    .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
    .slice(0, max)
    .map((a) => ({ id: a.id, text: alertText(a), time: clock(a.ts), problem: isProblem(a) }));
}
