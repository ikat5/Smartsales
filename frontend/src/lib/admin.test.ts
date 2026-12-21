import { describe, expect, it } from "vitest";
import { companyStatus, confirmMatches, jobStatus, windowSentence, type CompanyRow } from "./admin";

const now = new Date("2026-12-20T10:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const win = (next: string | null, open = false) => ({ interval_days: 7, last_update_at: null, next_update_at: next, open });

describe("confirmMatches", () => {
  it("accepts the exact name", () => expect(confirmMatches("Kohinoor Chemical", "Kohinoor Chemical")).toBe(true));
  it("ignores spaces around a pasted name", () => expect(confirmMatches("  Kohinoor Chemical \n", "Kohinoor Chemical")).toBe(true));
  it("rejects a different case", () => expect(confirmMatches("kohinoor chemical", "Kohinoor Chemical")).toBe(false));
  it("rejects a partial name and spaces inside the name", () => {
    expect(confirmMatches("Kohinoor", "Kohinoor Chemical")).toBe(false);
    expect(confirmMatches("Kohinoor  Chemical", "Kohinoor Chemical")).toBe(false);
  });
  it("rejects empty text, and never matches an empty name", () => {
    expect(confirmMatches("", "Kohinoor Chemical")).toBe(false);
    expect(confirmMatches("  ", "")).toBe(false);
  });
});

describe("windowSentence", () => {
  it("says open now when the window is open", () => expect(windowSentence(win(null, true), now)).toBe("The company can send an update now."));
  it("counts minutes, hours and days, rounding up", () => {
    expect(windowSentence(win(at(1)), now)).toBe("Next update opens in 1 minute.");
    expect(windowSentence(win(at(45 * MIN)), now)).toBe("Next update opens in 45 minutes.");
    expect(windowSentence(win(at(HOUR)), now)).toBe("Next update opens in 1 hour.");
    expect(windowSentence(win(at(5 * HOUR + 1)), now)).toBe("Next update opens in 6 hours.");
    expect(windowSentence(win(at(DAY)), now)).toBe("Next update opens in 1 day.");
    expect(windowSentence(win(at(2 * DAY + HOUR)), now)).toBe("Next update opens in 3 days.");
  });
  it("says open now when the date has passed", () => expect(windowSentence(win(at(-DAY)), now)).toBe("The company can send an update now."));
  it("does not invent a date when closed with none", () => expect(windowSentence(win(null), now)).toBe("Updates are closed. No date is set."));
});

describe("companyStatus", () => {
  const c = (o: Partial<CompanyRow>) => ({ sales_rows: 0, engines_done: 0, ...o }) as CompanyRow;
  it("waits for data", () => expect(companyStatus(c({}))).toEqual({ status: "watch", label: "Waiting for data" }));
  it("has data but is not analysed", () => expect(companyStatus(c({ sales_rows: 9, engines_done: 4 }))).toEqual({ status: "watch", label: "Data in, not analysed" }));
  it("is analysed at five", () => expect(companyStatus(c({ sales_rows: 9, engines_done: 5 }))).toEqual({ status: "good", label: "Analysed" }));
});

describe("jobStatus", () => {
  it("finished work is good", () => {
    expect(jobStatus("succeeded")).toEqual({ status: "good", label: "Done" });
    expect(jobStatus("loaded")).toEqual({ status: "good", label: "Loaded" });
  });
  it("failed or rejected work is a problem", () => {
    expect(jobStatus("failed")).toEqual({ status: "problem", label: "Failed" });
    expect(jobStatus("rejected")).toEqual({ status: "problem", label: "Rejected" });
  });
  it("work in progress is watch, with its own word", () => {
    expect(jobStatus("queued")).toEqual({ status: "watch", label: "Queued" });
    expect(jobStatus("running")).toEqual({ status: "watch", label: "Running" });
    expect(jobStatus("validated")).toEqual({ status: "watch", label: "Validated" });
  });
  it("no run yet is watch, never good", () => {
    expect(jobStatus(undefined)).toEqual({ status: "watch", label: "Not run" });
    expect(jobStatus("")).toEqual({ status: "watch", label: "Not run" });
  });
  it("an unknown status keeps its word as watch", () => expect(jobStatus("part_done")).toEqual({ status: "watch", label: "Part done" }));
});
