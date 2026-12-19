import { describe, expect, it } from "vitest";
import { checkInMessage, isCheckedIn, type CheckInReply } from "./checkin";

const base: CheckInReply = { result: "on_time", status: "on_time", market: "Colony Bazar", radius_m: 100, work_start: "09:00", distance_m: 50.4, checked_in_at: "2026-12-21T02:55:00Z" };

describe("checkInMessage", () => {
  it("says on time and late in Bangla and English", () => {
    expect(checkInMessage(base, "en")).toBe("Checked in at Colony Bazar, on time.");
    expect(checkInMessage({ ...base, result: "late", status: "late" }, "en")).toContain("late (work starts 09:00)");
    expect(checkInMessage(base, "bn")).toMatch(/[\u0980-\u09ff]/);
  });
  it("tells the SR how far away they are and what to do", () => {
    const m = checkInMessage({ ...base, result: "too_far", status: null, distance_m: 499.6, checked_in_at: null }, "en");
    expect(m).toBe("Not at the starting point. You are 500 m from Colony Bazar; come within 100 m and try again.");
  });
  it("shows the first check-in time in Bangladesh time", () => {
    expect(checkInMessage({ ...base, result: "already" }, "en")).toBe("You already checked in today at 08:55: on time.");
    expect(checkInMessage({ ...base, result: "already", status: "late" }, "en")).toContain("late.");
  });
  it("keeps a missing time from breaking the sentence", () => {
    expect(checkInMessage({ ...base, result: "already", checked_in_at: null }, "en")).toContain("at : ");
  });
});

describe("isCheckedIn", () => {
  it("is false only when refused", () => {
    expect(isCheckedIn({ ...base, result: "too_far" })).toBe(false);
    for (const result of ["on_time", "late", "already"] as const) expect(isCheckedIn({ ...base, result })).toBe(true);
  });
});
