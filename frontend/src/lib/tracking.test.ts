import { describe, expect, it } from "vitest";
import { agoLabel, hhmm, shopPoints, DEFAULT_INTERVAL_S, intervalFrom, msUntilNextPing, pathLine, pingNote, srPoints, breachWarnings, type LiveSr } from "./tracking";

describe("intervalFrom", () => {
  it("takes the server's interval", () => expect(intervalFrom({ interval_s: 30 })).toBe(30));
  it.each([null, undefined, {}, { interval_s: 0 }, { interval_s: -5 }, { interval_s: "60" }, { interval_s: NaN }])(
    "keeps the current one for %j", (r) => expect(intervalFrom(r, 45)).toBe(45));
  it("defaults to 60 seconds", () => expect(intervalFrom(null)).toBe(DEFAULT_INTERVAL_S));
});

describe("msUntilNextPing", () => {
  it("is now when nothing was sent yet", () => expect(msUntilNextPing(null, 5000, 60)).toBe(0));
  it("waits the rest of the interval", () => expect(msUntilNextPing(1000, 21_000, 60)).toBe(40_000));
  it("is now at exactly one interval and when overdue (a tab shown again)", () => {
    expect(msUntilNextPing(0, 60_000, 60)).toBe(0);
    expect(msUntilNextPing(0, 600_000, 60)).toBe(0);
  });
});

describe("pingNote", () => {
  it("names each state", () => {
    expect(pingNote({ sentAt: null, stored: false, failed: false })).toEqual({ key: "pingWaiting", status: "watch" });
    expect(pingNote({ sentAt: 1, stored: true, failed: false })).toEqual({ key: "pingOn", status: "good" });
    expect(pingNote({ sentAt: 1, stored: false, failed: false })).toEqual({ key: "pingOutside", status: "watch" });
    expect(pingNote({ sentAt: 1, stored: true, failed: true })).toEqual({ key: "pingFail", status: "problem" });
  });
});

describe("agoLabel", () => {
  const now = Date.parse("2026-12-20T10:00:00Z");
  it.each([[null, "no location today"], ["2026-12-20T10:00:00Z", "just now"], ["2026-12-20T09:55:30Z", "4 min ago"],
    ["2026-12-20T07:30:00Z", "2 h ago"], ["2026-12-20T10:05:00Z", "just now"]])("%s -> %s", (iso, out) => expect(agoLabel(iso, now)).toBe(out));
});

describe("map data", () => {
  const sr = (id: number, lon: number | null, lat: number | null): LiveSr => ({ salesman_id: id, name: id === 2 ? null : "Hasan", phone: null, market: null,
    assigned: true, checked_in: true, outside_fence: id === 1, last_ping_at: null, lon, lat, accuracy: null, source_tag: null });
  it("draws only SRs with a position and marks the selected one", () => {
    const f = srPoints([sr(1, 91.8, 24.9), sr(2, 91.9, 24.8), sr(3, null, null)], 2).features;
    expect(f.map((x) => x.properties)).toEqual([{ name: "Hasan", sel: 0, out: 1 }, { name: "#2", sel: 1, out: 0 }]);
  });
  it("makes a line from two points and none from fewer", () => {
    expect(pathLine([{ lon: 1, lat: 2 }]).features).toEqual([]);
    expect(pathLine([{ lon: 1, lat: 2 }, { lon: 1.001, lat: 2 }, { lon: 3, lat: 4 }]).features.map((f) => f.geometry)).toEqual([{ type: "LineString", coordinates: [[1, 2], [1.001, 2]] }]); // no line across a gap
  });
});

describe("hhmm and shopPoints", () => {
  it("shows Bangladesh time", () => expect(hhmm("2026-12-20T03:30:00Z")).toBe("09:30"));
  it("skips shops without a position and flags outside ones", () => {
    const f = shopPoints([{ name: "A", lon: 1, lat: 2, outside: true }, { name: null, lon: null, lat: null }, { name: "B", lon: 3, lat: 4 }]).features;
    expect(f.map((x) => x.properties)).toEqual([{ name: "A", outside: 1 }, { name: "B", outside: 0 }]);
  });
});

describe("breach report notes", () => {
  it("keeps the warning texts and ignores anything else", () => {
    expect(breachWarnings({ rows: [], warnings: ["Colony: no fence", 3, null] })).toEqual(["Colony: no fence"]);
    expect(breachWarnings({ rows: [] })).toEqual([]);
    expect(breachWarnings({ warnings: "x" })).toEqual([]);
    expect(breachWarnings(null)).toEqual([]);
  });
});
