import { describe, expect, it } from "vitest";
import { alertText, isProblem } from "./alerts";
import { en } from "./i18n";
import { answerProblem, APP_STATUS, eventKey, fitSize, isOpen, joinProblem, mapLink, optionLabel, orderEventKey, orderLines, reorder, type Spot } from "./shop";

const F = { shop_name: "Rahim Store", owner_name: "Rahim", phone: "01712345678", address: "12 Main Road", shop_type: "grocery" };
const SPOT: Spot = { lon: 91.8, lat: 24.9, accuracy_m: null, location_source: "pin" };

describe("the sign-up form", () => {
  it("names the first thing that is missing", () => {
    expect(joinProblem(F, SPOT, "a-long-password")).toBeNull();
    expect(joinProblem({ ...F, shop_name: "  " }, SPOT, "a-long-password")).toBe("needAll");
    expect(joinProblem({ ...F, address: "x" }, SPOT, "a-long-password")).toBe("needAll");
    expect(joinProblem(F, SPOT, "123456789")).toBe("needPassword");
    expect(joinProblem(F, null, "1234567890")).toBe("placeMissing");
  });
  it("takes the usual ways to write a mobile number, and only when signing up", () => {
    for (const phone of ["+880 1712-345678", "8801712345678", "0088 01712345678".replace("0088 0", "0088")]) expect(joinProblem({ ...F, phone }, SPOT, "a-long-password")).toBeNull();
    for (const phone of ["", "1712345678", "0171234567", "02123456789"]) expect(joinProblem({ ...F, phone }, SPOT, "a-long-password")).toBe("needMobile");
    expect(joinProblem({ ...F, phone: "" }, SPOT)).toBeNull();
  });
});

describe("orders", () => {
  const lines = [{ product_id: 1, name: "Soap", qty: 4, unit_price: 9, delivered_qty: 2 }, { product_id: 2, name: "Old", qty: 1, unit_price: 1, delivered_qty: null }];
  it("copies pieces of products still sold and names the others", () => {
    expect(reorder({ lines }, [{ id: 1 }])).toEqual({ cart: { 1: { qty: 4, refused: false } }, dropped: ["Old"] });
    expect(reorder({ lines: [] }, [])).toEqual({ cart: {}, dropped: [] });
    expect(orderLines({ 1: { qty: 4, refused: false } })).toEqual([{ product_id: 1, qty: 4 }]);
  });
  it("needs a reason to reject or to send less, and refuses an empty answer", () => {
    expect(answerProblem(lines, {}, "", true)).toBeNull();
    expect(answerProblem(lines, { 1: 3 }, "", true)).toBe("ansNeedReason");
    expect(answerProblem(lines, { 1: 3 }, "out of stock", true)).toBeNull();
    expect(answerProblem(lines, { 1: 0, 2: 0 }, "out of stock", true)).toBe("ansNothing");
    expect(answerProblem(lines, {}, " ", false)).toBe("ansNeedReason");
  });
});

describe("words", () => {
  it("has a text for every status and event", () => {
    for (const s of Object.values(APP_STATUS)) expect([en[s.label], en[s.text]].every(Boolean)).toBe(true);
    expect(en[eventKey("submitted")!]).toBe("Request sent");
    expect(eventKey("unknown")).toBeNull();
    expect(en[orderEventKey("placed")!]).toBe("Accepted by the dealer");
    expect([orderEventKey("failed"), orderEventKey("later-version")]).toEqual(["timelineFailed", null]);
    expect([isOpen({ status: "visited" }), isOpen({ status: "rejected" })]).toEqual([true, false]);
  });
  it("names config values, also one added later, and links to the map with latitude first", () => {
    expect(optionLabel("en", "type", "grocery")).toBe("Grocery");
    expect(optionLabel("bn", "type", "tea_stall")).toBe("tea stall");
    expect(mapLink({ lon: 91.8, lat: 24.9 })).toContain("query=24.9,91.8");
  });
  it("tells management about a new request without calling it a problem", () => {
    expect(alertText({ kind: "shop_request", detail: { shop: "Rahim Store" }, sr: null, market: null })).toBe("Rahim Store asks to join");
    expect(isProblem({ kind: "shop_request" })).toBe(false);
  });
});

describe("photo size", () => {
  it("shrinks to the limit and never enlarges", () => {
    expect(fitSize(4000, 3000, 1280)).toEqual([1280, 960]);
    expect(fitSize(300, 200, 1280)).toEqual([300, 200]);
    expect(fitSize(10000, 1, 100)).toEqual([100, 1]);
  });
});
