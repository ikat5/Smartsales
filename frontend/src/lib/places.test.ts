import { describe, expect, it } from "vitest";
import { MIN_QUERY, parsePlaces, searchUrl } from "./places";

const hit = (properties: object, coordinates: unknown = [91.868725, 24.8948943]) => ({ geometry: { type: "Point", coordinates }, properties });

describe("searchUrl", () => {
  it("waits for enough letters, not counting spaces", () => {
    expect(searchUrl("")).toBeNull();
    expect(searchUrl("  " + "a".repeat(MIN_QUERY - 1) + "  ")).toBeNull();
    expect(searchUrl("a".repeat(MIN_QUERY))).not.toBeNull();
  });
  it("sends the trimmed text, Bangla included, and keeps the search in the Sylhet area", () => {
    const u = new URL(searchUrl(" আম্বরখানা & Co ")!);
    expect(u.searchParams.get("q")).toBe("আম্বরখানা & Co");
    expect(u.searchParams.get("bbox")).toBe("90.9,23.9,92.6,25.3");
  });
});

describe("parsePlaces", () => {
  it("reads the name, the area and the point", () => {
    expect(parsePlaces({ features: [hit({ name: "Zindabazar Point", street: "Jollar Par Road", city: "Sylhet", county: "Sylhet Sadar Upazila" })] })).toEqual([
      { name: "Zindabazar Point", area: "Jollar Par Road, Sylhet, Sylhet Sadar Upazila", lat: 24.894894, lon: 91.868725 },
    ]);
  });
  it("does not repeat a word in the area, and uses the street when there is no name", () => {
    expect(parsePlaces({ features: [hit({ name: "Moulvibazar", city: "Moulvibazar", county: "Moulvibazar" })] })[0].area).toBe("");
    expect(parsePlaces({ features: [hit({ street: "VIP Road", housenumber: "12", city: "Sylhet" })] })[0]).toMatchObject({ name: "12 VIP Road", area: "Sylhet" });
  });
  it("shows the same place once", () => {
    const p = { name: "Beanibazar - Barlekha Highway", county: "Beanibazar Upazila" };
    expect(parsePlaces({ features: [hit(p), hit(p, [92.17, 24.78])] })).toHaveLength(1);
  });
  it("skips hits without a name or a usable point, and survives a reply that is not a list", () => {
    expect(parsePlaces({ features: [hit({ city: "Sylhet" }), hit({ name: "A" }, []), hit({ name: "B" }, ["x", 1]), { properties: null }, null] })).toEqual([]);
    for (const bad of [null, {}, "no", { features: 3 }]) expect(parsePlaces(bad)).toEqual([]);
  });
});
