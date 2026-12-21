import { describe, expect, it } from "vitest";
import { activityItems } from "./activity";
import { alertText, type Alert, type AlertList } from "./alerts";

const mk = (id: number, ts: string, kind = "on_time_arrival"): Alert => ({ id, day: "2026-01-01", ts, kind, detail: {}, seen_at: null, source_tag: "simulated", sr: "Hasan", sr_phone: null, market: "Bazar", route: null });
const list = { unread: 0, items: [mk(1, "2026-01-01T04:00:00Z"), mk(2, "2026-01-01T06:00:00Z", "late_arrival"), mk(3, "2026-01-01T05:00:00Z")] } as AlertList;

describe("activityItems", () => {
  it("is empty without data", () => expect(activityItems(undefined)).toEqual([]));
  it("sorts newest first and maps text and problem", () => {
    const r = activityItems(list);
    expect(r.map((x) => x.id)).toEqual([2, 3, 1]);
    expect(r[0].problem).toBe(true);
    expect(r[1].problem).toBe(false);
    expect(r[0].text).toBe(alertText(list.items[1]));
  });
  it("caps at max", () => expect(activityItems(list, 2)).toHaveLength(2));
});
