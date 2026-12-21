import { describe, expect, it } from "vitest";
import { parseRail, railValue } from "./rail";

describe("rail", () => {
  it("is collapsed only for 'collapsed'", () => {
    expect(parseRail("collapsed")).toBe(true);
    for (const v of ["open", null, "junk", ""]) expect(parseRail(v)).toBe(false);
  });
  it("round-trips", () => {
    expect(railValue(true)).toBe("collapsed");
    expect(railValue(false)).toBe("open");
    for (const c of [true, false]) expect(parseRail(railValue(c))).toBe(c);
  });
});
