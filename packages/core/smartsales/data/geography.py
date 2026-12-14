"""Districts, upazilas and WorldPop population."""

from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from rasterio.features import rasterize

from smartsales.data.retail_network import Areas

DIVISION_FIXES = {"Rajshani": "Rajshahi"}  # typo in the boundary file


def _layer(folder: Path, level: str) -> gpd.GeoDataFrame:
    path = next(p for p in folder.glob("*.geojson") if level in p.name.lower())
    return gpd.read_file(path)[["shapeName", "geometry"]]


def _parent(child: gpd.GeoDataFrame, parent: gpd.GeoDataFrame, column: str) -> list[str]:
    """Name of the parent polygon holding (or nearest to) each child's inner point."""
    out = []
    for point in child.geometry.representative_point():
        inside = parent[parent.contains(point)]
        row = inside.iloc[0] if len(inside) else parent.iloc[parent.distance(point).argmin()]
        out.append(row[column])
    return out


def load_boundaries(folder: Path) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    """(districts with division, upazilas with district). One row per name."""
    divisions = _layer(folder, "adm1").rename(columns={"shapeName": "division"})
    divisions["division"] = divisions["division"].replace(DIVISION_FIXES)
    districts = _layer(folder, "adm2").rename(columns={"shapeName": "district"})
    districts["division"] = _parent(districts, divisions, "division")
    upazilas = _layer(folder, "adm3").rename(columns={"shapeName": "upazila"})
    upazilas["district"] = _parent(upazilas, districts, "district")
    upazilas = upazilas.dissolve(["district", "upazila"], as_index=False)
    return districts, upazilas


def areas(districts: gpd.GeoDataFrame, upazilas: gpd.GeoDataFrame) -> Areas:
    points = upazilas.geometry.representative_point()
    return Areas(
        districts=dict(zip(districts["district"], districts.geometry, strict=True)),
        upazila_points={
            (d, u): (p.y, p.x)
            for d, u, p in zip(upazilas["district"], upazilas["upazila"], points, strict=True)
        },
    )


class Population:
    """WorldPop grid: totals per polygon and within a radius of points."""

    def __init__(self, path: Path) -> None:
        with rasterio.open(path) as src:
            grid = src.read(1, masked=True)
            self.transform = src.transform
        self.grid = np.where(grid.mask, 0, grid.data).astype(np.float32)

    def per_polygon(self, frame: gpd.GeoDataFrame) -> np.ndarray:
        shapes = ((g, i) for i, g in enumerate(frame.geometry, 1))
        ids = rasterize(shapes, out_shape=self.grid.shape, transform=self.transform, dtype="int32")
        totals = np.bincount(ids.ravel(), weights=self.grid.ravel(), minlength=len(frame) + 1)
        return np.asarray(totals[1:])

    def within(self, lat: np.ndarray, lon: np.ndarray, radius_m: float = 1000) -> np.ndarray:
        """Sum of pixels whose centre is within the radius (about one pixel of error)."""
        rows, cols = self.grid.shape
        dx, dy = self.transform.a, -self.transform.e
        row = np.floor((self.transform.f - lat) / dy).astype(int)
        col = np.floor((lon - self.transform.c) / dx).astype(int)
        height_m = dy * 110_570
        width_m = dx * 111_320 * np.cos(np.radians(np.mean(lat)))
        running = np.zeros((rows, cols + 1))
        np.cumsum(self.grid, axis=1, out=running[:, 1:], dtype=np.float64)
        total = np.zeros(len(lat))
        reach = int(radius_m // height_m)
        for offset in range(-reach, reach + 1):
            half = int(np.sqrt(radius_m**2 - (offset * height_m) ** 2) // width_m)
            r = row + offset
            ok = (r >= 0) & (r < rows)
            left = np.clip(col[ok] - half, 0, cols)
            right = np.clip(col[ok] + half + 1, 0, cols)
            total[ok] += running[r[ok], right] - running[r[ok], left]
        return total

    def urban_share(self, frame: gpd.GeoDataFrame, threshold_per_km2: float) -> np.ndarray:
        """Share of each polygon's people living in ~1 km blocks denser than the threshold."""
        dx, dy = self.transform.a, -self.transform.e
        lat = self.transform.f - dy * self.grid.shape[0] / 2
        high, wide = (
            round(1000 / (dy * 110_570)),
            round(1000 / (dx * 111_320 * np.cos(np.radians(lat)))),
        )
        rows, cols = self.grid.shape[0] // high, self.grid.shape[1] // wide
        blocks = self.grid[: rows * high, : cols * wide].reshape(rows, high, cols, wide)
        blocks = blocks.sum(axis=(1, 3), dtype=np.float64)
        area_km2 = (high * dy * 110_570) * (wide * dx * 111_320 * np.cos(np.radians(lat))) / 1e6
        transform = self.transform * self.transform.scale(wide, high)
        shapes = ((g, i) for i, g in enumerate(frame.geometry, 1))
        ids = rasterize(shapes, out_shape=blocks.shape, transform=transform, dtype="int32").ravel()
        people = blocks.ravel()
        dense = np.where(people / area_km2 >= threshold_per_km2, people, 0)
        total = np.bincount(ids, weights=people, minlength=len(frame) + 1)[1:]
        urban = np.bincount(ids, weights=dense, minlength=len(frame) + 1)[1:]
        return np.asarray(np.divide(urban, total, out=np.zeros_like(urban), where=total > 0))
