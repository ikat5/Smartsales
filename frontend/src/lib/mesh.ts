import { cellToBoundary, polygonToCells } from "h3-js";

export const SYLHET_BBOX = { west: 90.95, south: 23.97, east: 92.5, north: 25.2 }; // shortcut: Sylhet Division's bounding box, not its outline; use the division polygon if the ETL ever ships it to the frontend

export function meshCells(bbox = SYLHET_BBOX, res = 6): [number, number][][] {
  if (bbox.east <= bbox.west || bbox.north <= bbox.south) return [];
  const polygon = [
    [bbox.west, bbox.south],
    [bbox.east, bbox.south],
    [bbox.east, bbox.north],
    [bbox.west, bbox.north],
    [bbox.west, bbox.south],
  ];
  return polygonToCells([polygon], res, true).map((cell) => cellToBoundary(cell, true));
}

export function project(
  ring: [number, number][],
  bbox: typeof SYLHET_BBOX,
  w: number,
  h: number,
): string {
  const dx = bbox.east - bbox.west;
  const dy = bbox.north - bbox.south;
  return ring
    .map(([lon, lat]) => {
      const x = dx === 0 ? 0 : Math.round((((lon - bbox.west) / dx) * w) * 10) / 10;
      const y = dy === 0 ? 0 : Math.round((((bbox.north - lat) / dy) * h) * 10) / 10;
      return `${x},${y}`;
    })
    .join(" ");
}
