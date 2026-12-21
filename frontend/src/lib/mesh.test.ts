import { describe, expect, it } from "vitest";
import { meshCells, project, SYLHET_BBOX } from "./mesh";

describe("meshCells", () => {
  it("returns between 150 and 1500 cells over Sylhet Division, each with 6 or 7 points", () => {
    const cells = meshCells();
    expect(cells.length).toBeGreaterThanOrEqual(150);
    expect(cells.length).toBeLessThanOrEqual(1500);
    for (const ring of cells) {
      expect(ring.length === 6 || ring.length === 7).toBe(true);
    }
  });

  it("places every vertex within the bounding box plus a 0.1 degree cell margin", () => {
    const pad = 0.1;
    const cells = meshCells(SYLHET_BBOX, 6);
    for (const ring of cells) {
      for (const [lon, lat] of ring) {
        expect(lon).toBeGreaterThanOrEqual(SYLHET_BBOX.west - pad);
        expect(lon).toBeLessThanOrEqual(SYLHET_BBOX.east + pad);
        expect(lat).toBeGreaterThanOrEqual(SYLHET_BBOX.south - pad);
        expect(lat).toBeLessThanOrEqual(SYLHET_BBOX.north + pad);
      }
    }
  });

  it("returns empty array for an empty or inverted bounding box", () => {
    expect(meshCells({ west: 91, east: 91, south: 24, north: 24 })).toEqual([]);
  });
});

describe("project", () => {
  it("maps bbox corners to 0,0, 1000,0, 0,800 and 1000,800 with north at y=0", () => {
    const corners: [number, number][] = [
      [SYLHET_BBOX.west, SYLHET_BBOX.north],
      [SYLHET_BBOX.east, SYLHET_BBOX.north],
      [SYLHET_BBOX.west, SYLHET_BBOX.south],
      [SYLHET_BBOX.east, SYLHET_BBOX.south],
    ];
    expect(project(corners, SYLHET_BBOX, 1000, 800)).toBe("0,0 1000,0 0,800 1000,800");
  });

  it("maps the bbox midpoint to the SVG centre", () => {
    const mid: [number, number][] = [
      [(SYLHET_BBOX.west + SYLHET_BBOX.east) / 2, (SYLHET_BBOX.south + SYLHET_BBOX.north) / 2],
    ];
    expect(project(mid, SYLHET_BBOX, 1000, 800)).toBe("500,400");
  });

  it("handles empty rings and zero-span bboxes without NaN", () => {
    expect(project([], SYLHET_BBOX, 1000, 800)).toBe("");
    const pts = project([[91, 24]], { west: 91, east: 91, south: 24, north: 24 }, 1000, 800);
    expect(pts).toBe("0,0");
  });
});
