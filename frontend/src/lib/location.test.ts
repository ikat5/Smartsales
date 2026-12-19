import { describe, expect, it } from "vitest";
import { gateFor, geoProblem, permFromGeoError, type Perm } from "./location";

describe("gateFor", () => {
  it("opens only when the location is granted", () => {
    expect(gateFor("granted")).toBe("open");
  });
  it.each<Perm>(["prompt", "denied", "unsupported"])("blocks everything else on %s", (p) => {
    expect(gateFor(p)).toBe("blocked");
  });
  it("waits while it does not know yet, and does not flash the page", () => {
    expect(gateFor("checking")).toBe("checking");
  });
});

describe("geolocation errors", () => {
  it("treats only error code 1 as a refusal", () => {
    expect(permFromGeoError(1)).toBe("denied");
    expect(permFromGeoError(2)).toBeNull();
    expect(permFromGeoError(3)).toBeNull();
  });
  it("names the GPS problem for the SR", () => {
    expect(geoProblem(3)).toBe("geoTimeout");
    expect(geoProblem(2)).toBe("geoUnavailable");
  });
});
