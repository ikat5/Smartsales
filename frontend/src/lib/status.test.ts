import { describe, expect, it } from "vitest";
import { statusFor } from "./status";

describe("statusFor, lower is better (wastage)", () => {
  const limit = { problem: 15, watch: 10 };
  it("is good below the watch line", () => expect(statusFor(8, limit, "lower")).toBe("good"));
  it("is good exactly at the watch line", () => expect(statusFor(10, limit, "lower")).toBe("good"));
  it("is watch between the lines", () => expect(statusFor(12, limit, "lower")).toBe("watch"));
  it("is watch exactly at the limit", () => expect(statusFor(15, limit, "lower")).toBe("watch"));
  it("is a problem above the limit", () => expect(statusFor(20.9, limit, "lower")).toBe("problem"));
  it("has no watch band without a watch line", () => {
    expect(statusFor(15, { problem: 15 }, "lower")).toBe("good");
    expect(statusFor(15.1, { problem: 15 }, "lower")).toBe("problem");
  });
});

describe("statusFor, higher is better (target met)", () => {
  const limit = { problem: 50, watch: 80 };
  it("is good above the watch line", () => expect(statusFor(95, limit, "higher")).toBe("good"));
  it("is good exactly at the watch line", () => expect(statusFor(80, limit, "higher")).toBe("good"));
  it("is watch between the lines", () => expect(statusFor(60, limit, "higher")).toBe("watch"));
  it("is watch exactly at the limit", () => expect(statusFor(50, limit, "higher")).toBe("watch"));
  it("is a problem below the limit", () => expect(statusFor(49, limit, "higher")).toBe("problem"));
  it("handles zero", () => expect(statusFor(0, limit, "higher")).toBe("problem"));
});

describe("statusFor without a value or a limit", () => {
  it("gives no status for a missing value, never a false On track", () => {
    expect(statusFor(null, { problem: 15 }, "lower")).toBeNull();
    expect(statusFor(undefined, { problem: 15 }, "lower")).toBeNull();
    expect(statusFor(Number.NaN, { problem: 15 }, "lower")).toBeNull();
  });
  it("gives no status without a configured limit", () => {
    expect(statusFor(5, null, "lower")).toBeNull();
    expect(statusFor(5, { problem: Number.NaN }, "lower")).toBeNull();
  });
});
