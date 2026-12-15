"""H3 resolution-8 cells across Sylhet Division with the features later engines need.

Each cell gets its union/ward (centroid inside, else nearest), upazila, district and zone, and a `features` JSONB
with a parallel `feature_tags` JSONB (feature -> source tag). Fails if any required feature is null.
Run after boundaries, census, population, osm, shops and flood.
"""
import json

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
import rasterio
from rasterio.features import rasterize
from geoalchemy2 import Geometry
from shapely.geometry import Polygon
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import JSONB

from app.db import get_engine
from etl.common import BASE_LEVELS, RAW_DIR, UTM, download, etl_run, load_yaml, log, read_units
from etl.population import H3_OUT

L = log("etl.h3")
INCOME_URL = ("https://data.humdata.org/dataset/15647717-9923-4f27-93ff-fb05be68f192/resource/"
              "2c98d7f3-ebcf-492d-bcdc-ceac763b8671/download/bgd2013incpov.tif")
POP_COLS = ["pop_total", "pop_women", "pop_men", "pop_youth_15_24", "pop_women_15_49"]


class FeatureError(RuntimeError):
    pass


def cell_polygon(c: str) -> Polygon:
    return Polygon([(lng, lat) for lat, lng in h3.cell_to_boundary(c)])


def build_cells(division_geom, res: int, extra: list[str]) -> gpd.GeoDataFrame:
    cells = set(h3.geo_to_cells(division_geom.__geo_interface__, res)) | set(extra)
    cells = sorted(cells)
    g = gpd.GeoDataFrame({"h3": cells}, geometry=[cell_polygon(c) for c in cells], crs=4326)
    g["centroid"] = gpd.points_from_xy([h3.cell_to_latlng(c)[1] for c in cells],
                                       [h3.cell_to_latlng(c)[0] for c in cells], crs=4326)
    return g


def assign_units(cells: gpd.GeoDataFrame, units: gpd.GeoDataFrame) -> pd.DataFrame:
    pts = cells[["h3", "centroid"]].set_geometry("centroid").to_crs(UTM)
    uu = units[["id", "upazila_id", "district_id", "zone", "geom"]].to_crs(UTM)
    j = gpd.sjoin_nearest(pts, uu, how="left", max_distance=20_000).drop_duplicates("h3")
    return j.set_index("h3")[["id", "upazila_id", "district_id", "zone"]].rename(columns={"id": "union_or_ward_id"})


def income_at(points: gpd.GeoSeries) -> np.ndarray:
    f = download(INCOME_URL, RAW_DIR / "poverty" / "bgd2013incpov.tif")
    with rasterio.open(f) as r:
        vals = np.array([v[0] for v in r.sample([(p.x, p.y) for p in points])], dtype=float)
        nod = r.nodata
    vals[(vals == nod) | (vals < -1e300) | ~np.isfinite(vals)] = np.nan
    return np.clip(vals, 0, None)


def nearest_km(cents_utm: gpd.GeoSeries, pts: gpd.GeoDataFrame) -> np.ndarray:
    if pts.empty:
        return np.full(len(cents_utm), np.nan)
    left = gpd.GeoDataFrame(geometry=cents_utm.values, crs=UTM)
    j = gpd.sjoin_nearest(left, pts.to_crs(UTM)[["geom"]].set_geometry("geom"), distance_col="d")
    return (j.groupby(level=0).d.min().reindex(range(len(left))).values / 1000).round(3)


def flood_share(cells, flood_geoms, deg: float, child_res: int) -> pd.Series:
    w, s_, e, n = flood_geoms.total_bounds
    width, height = int(np.ceil((e - w) / deg)), int(np.ceil((n - s_) / deg))
    transform = rasterio.transform.from_origin(w, n, deg, deg)
    mask = rasterize(((g, 1) for g in flood_geoms), out_shape=(height, width), transform=transform, fill=0,
                     dtype="uint8")
    owner, lat, lng = [], [], []
    for c in cells:
        for ch in h3.cell_to_children(c, child_res):
            y, x = h3.cell_to_latlng(ch)
            owner.append(c), lat.append(y), lng.append(x)
    col = np.floor((np.array(lng) - w) / deg).astype(int)
    row = np.floor((n - np.array(lat)) / deg).astype(int)
    inside = (row >= 0) & (row < height) & (col >= 0) & (col < width)
    wet = np.zeros(len(owner), dtype=float)
    wet[inside] = mask[row[inside], col[inside]]
    return pd.Series(wet).groupby(np.array(owner)).mean().reindex(cells).round(4)


def main() -> dict:
    cfg = load_yaml("etl.yaml")
    hc = cfg["h3_features"]
    res = cfg["h3_resolution"]
    eng = get_engine()
    with etl_run("h3_features", __file__, params={"resolution": res, "required": hc["required"],
                                                  "haor_flood_share_min": hc["haor_flood_share_min"]},
                 inputs={"population": str(H3_OUT.name), "income": INCOME_URL}) as out:
        division = read_units(("division",)).geom.iloc[0]
        units = read_units(BASE_LEVELS)
        districts = read_units(("district",)).set_index("id")
        pop = pd.read_parquet(H3_OUT).set_index("h3")
        cells = build_cells(division, res, pop.index.tolist())
        cells = cells.join(assign_units(cells, units), on="h3")
        if cells.union_or_ward_id.isna().any():
            raise FeatureError(f"{int(cells.union_or_ward_id.isna().sum())} cells have no union/ward within 20 km")
        f = pd.DataFrame(index=cells.h3)
        tags: dict[str, str] = {}

        # Population (estimated: Meta density raked to BBS 2022 district totals).
        for c in POP_COLS:
            f[c] = pop[c].reindex(f.index).fillna(0.0).round(2)
            tags[c] = "estimated"
        area_km2 = cells.to_crs(UTM).area.values / 1e6
        f["pop_density_km2"] = (f.pop_total / area_km2).round(1)
        tags["pop_density_km2"] = "estimated"
        # Shares: the cell's own when it has people, else its union/ward's.
        unit_pop = units.set_index("id")
        u_share = {
            "women_share": unit_pop.pop_female / unit_pop.population.clip(lower=1),
            "youth_share": unit_pop.stats.map(lambda s: s.get("youth_15_24_share", {}).get("value")),
            "women_15_49_share": unit_pop.stats.map(lambda s: s.get("women_15_49_share", {}).get("value")),
        }
        num = {"women_share": "pop_women", "youth_share": "pop_youth_15_24", "women_15_49_share": "pop_women_15_49"}
        uw = cells.set_index("h3").union_or_ward_id
        for k, col in num.items():
            own = f[col] / f.pop_total.where(f.pop_total >= 1)
            f[k] = own.fillna(uw.map(u_share[k])).astype(float).round(4)
            tags[k] = "estimated"

        # Affluence: modelled 2013 income (USD), percentile rank within the division.
        inc = pd.Series(income_at(cells["centroid"]), index=f.index)
        inc = inc.fillna(inc.groupby(cells.set_index("h3").district_id).transform("median"))
        f["income_usd_2013"] = inc.round(2)
        f["affluence_index"] = inc.rank(pct=True).round(4)
        tags["income_usd_2013"] = tags["affluence_index"] = "real"

        # POI counts and distances (OSM), shop counts (Mendeley).
        pois = gpd.read_postgis(text("select category, h3, geom from pois"), eng, geom_col="geom")
        counts = pois.groupby(["h3", "category"]).size().unstack(fill_value=0)
        for cat in hc["count_categories"]:
            f[f"n_{cat}"] = counts[cat].reindex(f.index).fillna(0).astype(int) if cat in counts else 0
            tags[f"n_{cat}"] = "real"
        shops = pd.read_sql(text("select h3, count(*) n from shops where company_id is null group by h3"), eng)
        f["n_shops_mendeley"] = shops.set_index("h3").n.reindex(f.index).fillna(0).astype(int)
        tags["n_shops_mendeley"] = "real"
        cents_utm = cells["centroid"].to_crs(UTM)
        for cat in hc["distance_categories"]:
            f[f"dist_{cat}_km"] = nearest_km(cents_utm, pois[pois.category == cat])
            tags[f"dist_{cat}_km"] = "real"

        # 2022 flood share (UNOSAT): rasterise flood water once, sample it at each cell's res-10 child centres.
        # (A polygon overlay is too slow: the main flood part has ~0.5M vertices and thousands of holes.)
        fl = gpd.read_postgis(text("select geom from flood_polygons"), eng, geom_col="geom")
        if fl.empty:
            raise FeatureError("flood_polygons is empty: run etl.flood first")
        f["flood_share_2022"] = flood_share(f.index, fl.geom, hc["flood_raster_deg"], hc["flood_child_res"])
        f["haor_flag"] = (f.flood_share_2022 >= hc["haor_flood_share_min"]).astype(int)
        tags["flood_share_2022"] = "real"
        tags["haor_flag"] = "estimated"

        # District census indicators (BBS 2022, real at district resolution).
        dist_of = cells.set_index("h3").district_id
        for name in cfg["census"]["indicators"]:
            f[f"census_{name}"] = dist_of.map(districts.stats.map(lambda s: s.get(name, {}).get("value")))
            tags[f"census_{name}"] = "real"

        nulls = {c: int(f[c].isna().sum()) for c in hc["required"] if c not in f or f[c].isna().any()}
        if nulls:
            raise FeatureError(f"required H3 features have nulls: {nulls}")

        rows = cells[["h3", "union_or_ward_id", "upazila_id", "district_id", "zone", "geometry"]].copy()
        rows["resolution"] = res
        rows["features"] = [json.dumps(r) for r in f.reset_index(drop=True).to_dict("records")]
        rows["feature_tags"] = json.dumps(tags)
        rows = rows.rename_geometry("geom")
        with eng.begin() as c:
            c.execute(text("delete from h3_cells"))
            rows.to_postgis("h3_cells", c, if_exists="append", index=False, chunksize=2000,
                                                     dtype={"features": JSONB, "feature_tags": JSONB,
                                                            "geom": Geometry("POLYGON", 4326)})
            c.execute(text("update h3_cells set centroid = ST_Centroid(geom)"))
        out["cells"] = len(rows)
        out["features"] = list(f.columns)
        out["pop_total_sum"] = round(float(f.pop_total.sum()))
        out["haor_cells"] = int(f.haor_flag.sum())
    L.info("h3_cells loaded: %s", {k: v for k, v in out.items() if k != "features"})
    return out


if __name__ == "__main__":
    main()
