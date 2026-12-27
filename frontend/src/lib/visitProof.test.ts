import { describe, expect, it } from "vitest";
import { endProof, isMocked, proofOf } from "./visitProof";

describe("proof of a visit", () => {
  it("sends the place, the accuracy and the phone's clock", () => {
    expect(proofOf({ lon: 91, lat: 24, accuracy: 12 }, new Date("2027-03-01T04:00:00Z"), false)).toEqual({ lon: 91, lat: 24, accuracy: 12, phone_at: "2027-03-01T04:00:00.000Z", mocked: false });
    expect(proofOf({ lon: 91, lat: 24 }).accuracy).toBeNull();
  });
  it("asks the app about a false position, and a browser never knows", () => {
    expect(isMocked(undefined)).toBe(false);
    expect(isMocked({})).toBe(false);
    expect(isMocked({ SalesgateApp: { mocked: () => true } })).toBe(true);
    expect(isMocked({ SalesgateApp: { mocked: () => { throw new Error("gone"); } } })).toBe(false);
  });
  it("ends without a place when the phone finds none in time", async () => {
    expect(await endProof(() => Promise.reject("locNoFix"))).not.toHaveProperty("lon");
    expect(await endProof(() => new Promise(() => undefined), 5)).toMatchObject({ mocked: false });
    expect(await endProof(async () => ({ lon: 1, lat: 2, accuracy: 3 }))).toMatchObject({ lon: 1, lat: 2, accuracy: 3 });
  });
});
