import { describe, expect, it } from "vitest";
import { canSave, explainError, explainIssue, fileProblem, hasProblems, importResult, setupSteps, sizeLabel, stageProgress, updateProgress, summarize, uploadSteps, type Issue, type Report } from "./upload";

const issue = (o: Partial<Issue>): Issue => ({ check: "number", severity: "error", rows: 1, examples: [4], message: "`qty` is not a number.", ...o });
const report = (o: Partial<Report> = {}): Report => ({ rows_in: 10, rows_valid: 10, rows_excluded: 0, can_load: true, forecast_blocked: null, issues: [], ...o });

describe("summarize", () => {
  it("counts good, warning and error rows", () => {
    const r = report({ rows_valid: 8, rows_excluded: 2, issues: [issue({ rows: 2 }), issue({ check: "week_start", severity: "warning", rows: 3, examples: [2] })] });
    expect(summarize(r)).toEqual({ good: 5, warning: 3, error: 2 });
  });
  it("is all zeros for an empty report", () => expect(summarize(report({ rows_in: 0, rows_valid: 0 }))).toEqual({ good: 0, warning: 0, error: 0 }));
  it("is all errors when every row is bad", () => {
    expect(summarize(report({ rows_valid: 0, rows_excluded: 10, can_load: false, issues: [issue({ rows: 10 })] }))).toEqual({ good: 0, warning: 0, error: 10 });
  });
  it("never counts more warning rows than valid rows (rows can carry two warnings)", () => {
    const w = (rows: number) => issue({ severity: "warning", rows });
    expect(summarize(report({ rows_valid: 4, rows_excluded: 6, issues: [w(3), w(3)] }))).toEqual({ good: 0, warning: 4, error: 6 });
  });
  it("does not count info issues as warnings", () => {
    expect(summarize(report({ issues: [issue({ severity: "info", rows: 5 })] })).warning).toBe(0);
  });
});

describe("importResult", () => {
  const r = report({ rows_in: 5, rows_valid: 3, rows_excluded: 2, rows_duplicate: 1 });
  it("uses the counts of the finished job", () => {
    expect(importResult(r, { rows_valid: 3, rows_excluded: 2, rows_new: 1, rows_updated: 2 })).toBe("5 rows in the file: 3 imported (1 new, 2 updated), 2 failed, 1 of them a duplicate.");
  });
  it("falls back to the check when the job gives no counts", () => expect(importResult(report(), null)).toBe("10 rows in the file: 10 imported, 0 failed."));
});

describe("hasProblems and canSave", () => {
  it("a clean file can be saved", () => {
    expect(hasProblems(report())).toBe(false);
    expect(canSave(report(), false)).toBe(true);
  });
  it("red rows block Save until the user chooses to leave them out", () => {
    const r = report({ rows_valid: 8, rows_excluded: 2, issues: [issue({ rows: 2 })] });
    expect(hasProblems(r)).toBe(true);
    expect(canSave(r, false)).toBe(false);
    expect(canSave(r, true)).toBe(true);
  });
  it("a file the server cannot load is never saved, even with the choice", () => {
    const r = report({ rows_valid: 0, rows_excluded: 10, can_load: false, issues: [issue({ rows: 0, check: "columns", examples: [] })] });
    expect(canSave(r, true)).toBe(false);
  });
  it("warnings alone do not block Save", () => {
    expect(canSave(report({ issues: [issue({ severity: "warning", rows: 2 })] }), false)).toBe(true);
  });
  it("no report, nothing to save", () => expect(canSave(null, true)).toBe(false));
});

describe("uploadSteps", () => {
  const states = (s: Parameters<typeof uploadSteps>[0]) => uploadSteps(s).map((x) => x.state);
  const none = { hasFile: false, checked: false, problems: false, saved: false };
  it("starts on Choose file", () => expect(states(none)).toEqual(["current", "next", "next", "next"]));
  it("names the four steps", () => expect(uploadSteps(none).map((x) => x.label)).toEqual(["Choose file", "Check", "Fix problems", "Save"]));
  it("moves to Check once a file is chosen", () => expect(states({ ...none, hasFile: true })).toEqual(["done", "current", "next", "next"]));
  it("stops on Fix problems while red rows remain, so Save is not reachable", () => {
    expect(states({ hasFile: true, checked: true, problems: true, saved: false })).toEqual(["done", "done", "current", "next"]);
  });
  it("moves to Save when the check is clean", () => {
    expect(states({ hasFile: true, checked: true, problems: false, saved: false })).toEqual(["done", "done", "done", "current"]);
  });
  it("is all done after saving", () => expect(states({ hasFile: true, checked: true, problems: false, saved: true })).toEqual(["done", "done", "done", "done"]));
  it("going back to Choose file (no file, no check) clears the check", () => {
    expect(states({ hasFile: false, checked: false, problems: true, saved: false })).toEqual(["current", "next", "next", "next"]);
  });
  it("ignores a stale check when there is no file", () => {
    expect(states({ hasFile: false, checked: true, problems: false, saved: false })).toEqual(["current", "next", "next", "next"]);
  });
});

describe("explainIssue", () => {
  it("gives a plain title and fix for a known code, and the exact lines and column", () => {
    const x = explainIssue(issue({ check: "number", rows: 7, examples: [4, 9, 12, 13, 20] }));
    expect(x.title).toMatch(/not a number/i);
    expect(x.fix).toMatch(/number/i);
    expect(x.column).toBe("qty");
    expect(x.where).toBe("Lines 4, 9, 12, 13 and 20, and 2 more");
  });
  it("says 'Line' for one line, 'N rows' when no examples exist, and 'the whole file' for a file-level problem", () => {
    expect(explainIssue(issue({ rows: 1, examples: [6] })).where).toBe("Line 6");
    expect(explainIssue(issue({ rows: 4, examples: [] })).where).toBe("4 rows");
    expect(explainIssue(issue({ check: "columns", rows: 0, examples: [], message: "Missing required columns: sku." })).where).toBe("The whole file");
  });
  it("lists up to three lines with 'and' before the last", () => {
    expect(explainIssue(issue({ rows: 2, examples: [3, 8] })).where).toBe("Lines 3 and 8");
  });
  it("falls back to a sentence plus the code for an unknown code", () => {
    const x = explainIssue(issue({ check: "weird_new_check", message: "Something odd." }));
    expect(x.title).toContain("weird_new_check");
    expect(x.fix).toMatch(/fix the lines/i);
  });
  it("has no column when the message names none", () => {
    expect(explainIssue(issue({ check: "empty", message: "The file has a header but no rows." })).column).toBeNull();
  });
});

describe("explainError", () => {
  it("explains a network failure", () => expect(explainError("Failed to fetch")).toMatch(/internet/i));
  it("explains a generic server failure by status", () => {
    expect(explainError("Request failed (500)")).toMatch(/our side/i);
    expect(explainError("Request failed (413)")).toMatch(/too large|50 MB/i);
    expect(explainError("Request failed (403)")).toMatch(/not allowed/i);
    expect(explainError("Request failed (422)")).toMatch(/code 422/i);
  });
  it("keeps the server's own sentence and adds what to do", () => {
    const e = explainError("The file is larger than 50 MB.");
    expect(e).toContain("The file is larger than 50 MB.");
    expect(e).toMatch(/try again/i);
    expect(explainError("Bad header")).toMatch(/^Bad header\. Try again/i);
  });
  it("handles an empty message", () => expect(explainError("")).toMatch(/something went wrong/i));
});

describe("fileProblem", () => {
  const MB = 2 ** 20;
  it("accepts a normal csv and spreadsheets when allowed", () => {
    expect(fileProblem({ name: "sales.csv", size: 1000 }, false)).toBeNull();
    expect(fileProblem({ name: "Sales.XLSX", size: 1000 }, true)).toBeNull();
  });
  it("rejects an empty file", () => expect(fileProblem({ name: "a.csv", size: 0 }, false)).toMatch(/empty/i));
  it("rejects a file over 50 MB and says its size", () => expect(fileProblem({ name: "a.csv", size: 51 * MB }, false)).toMatch(/51\.0 MB.*50 MB/));
  it("accepts exactly 50 MB", () => expect(fileProblem({ name: "a.csv", size: 50 * MB }, false)).toBeNull());
  it("rejects a spreadsheet where only csv is allowed", () => expect(fileProblem({ name: "a.xlsx", size: 5 }, false)).toMatch(/CSV UTF-8/));
  it("rejects other types", () => {
    expect(fileProblem({ name: "a.pdf", size: 5 }, true)).toMatch(/\.csv, \.xlsx or \.xls/);
    expect(fileProblem({ name: "a.pdf", size: 5 }, false)).toMatch(/Choose a \.csv file/);
  });
});

describe("sizeLabel", () => {
  it("uses bytes, KB and MB", () => {
    expect(sizeLabel(512)).toBe("512 B");
    expect(sizeLabel(2048)).toBe("2.0 KB");
    expect(sizeLabel(5 * 2 ** 20)).toBe("5.0 MB");
  });
});

describe("setupSteps", () => {
  const st = (d: [boolean, boolean, boolean]) => setupSteps(d).map((x) => x.state);
  it("starts on the company profile", () => expect(st([false, false, false])).toEqual(["current", "next", "next"]));
  it("moves on as each part is done", () => {
    expect(st([true, false, false])).toEqual(["done", "current", "next"]);
    expect(st([true, true, false])).toEqual(["done", "done", "current"]);
    expect(st([true, true, true])).toEqual(["done", "done", "done"]);
  });
  it("points at the first gap when a later part is already done", () => expect(st([false, true, true])).toEqual(["current", "done", "done"]));
});

describe("updateProgress", () => {
  it("counts the stages of a data update that are finished", () => {
    expect(updateProgress("check")).toBe(0);
    expect(updateProgress("load")).toBeCloseTo(1 / 3);
    expect(updateProgress("run")).toBeCloseTo(2 / 3);
    expect(updateProgress("done")).toBe(1);
  });
  it("shows no bar for a failed or unknown stage", () => {
    expect(updateProgress("failed")).toBeNull();
    expect(updateProgress(null)).toBeNull();
  });
});

describe("stageProgress", () => {
  it("rounds to a whole percent", () => expect(stageProgress(1 / 3)).toEqual({ scale: 1 / 3, pct: 33 }));
  it("clamps values outside 0 to 1", () => {
    expect(stageProgress(-0.5)).toEqual({ scale: 0, pct: 0 });
    expect(stageProgress(1.7)).toEqual({ scale: 1, pct: 100 });
  });
  it("treats NaN as nothing done", () => expect(stageProgress(NaN)).toEqual({ scale: 0, pct: 0 }));
});
