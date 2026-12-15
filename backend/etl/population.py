"""Population per union/ward and per H3 cell.

Meta High Resolution Population Density Maps 2020 (HDX, CC BY 4.0) give the spatial pattern; totals are raked to the
BBS Census 2022 district totals loaded by census.py (total to total, women to female, men to male). Union/ward and
upazila numbers are therefore `estimated`; district and division totals stay `real`.
Run after boundaries.py and census.py.
"""
import json

import h3
import numpy as np
import pandas as pd
import rasterio
from rasterio.features import rasterize
from rasterio.windows import from_bounds
from sqlalchemy import text

from app.db import get_engine
from etl.common import BASE_LEVELS, DERIVED_DIR, RAW_DIR, download, etl_run, load_yaml, log, read_units

L = log("etl.population")
HDX = "https://data.humdata.org/dataset/8c5e9740-68aa-446e-9e28-9803d5c0b39c/resource/"
RASTERS = {  # feature -> (file stem, HDX resource path)
    "pop_total": ("bgd_general_2020", "a87a3d80-5563-4e1f-a1b2-5215d216ec1e/download/bgd_general_2020_geotiff.zip"),
    "pop_women": ("bgd_women_2020", "30215ebc-1419-4d5c-b7b0-8598efe09f96/download/bgd_women_2020_geotiff.zip"),
    "pop_men": ("bgd_men_2020", "97028aa6-fe50-4248-9dc1-3d0fc67f4ff1/download/bgd_men_2020_geotiff.zip"),
    "pop_youth_15_24": ("bgd_youth_15_24_2020",
                        "7eb428d6-9b0a-4f48-a564-3d16853aaaf6/download/bgd_youth_15_24_2020_geotiff.zip"),
    "pop_women_15_49": ("bgd_women_of_reproductive_age_15_49_2020",
                        "b9a9f696-26a4-4386-9ca0-9b2ab7a4ba03/download/bgd_women_of_reproductive_age_15_49_2020_geotiff.zip"),
}
# Which district total each raster is raked to.
RAKE_TO = {"pop_total": "population", "pop_women": "pop_female", "pop_men": "pop_male",
           "pop_youth_15_24": "population", "pop_women_15_49": "population"}
SOURCE = "Meta HRSL 2020 density raked to BBS Census 2022 district totals"
H3_OUT = DERIVED_DIR / "h3_population.parquet"


def cropped(stem: str, resource: str, bbox: list[float]) -> rasterio.DatasetReader:
    out = DERIVED_DIR / f"meta_{stem}_sylhet.tif"
    if not out.exists():
        z = download(HDX + resource, RAW_DIR / "meta_pop" / f"{stem}_geotiff.zip", min_bytes=10_000_000)
        with rasterio.open(f"zip://{z}!{stem}.tif") as src:
            win = from_bounds(*bbox, transform=src.transform).round_offsets().round_lengths()
            arr = src.read(1, window=win).astype("float32")
            if src.nodata is not None:
                arr[arr == src.nodata] = 0
            arr[~np.isfinite(arr)] = 0
            prof = dict(driver="GTiff", height=arr.shape[0], width=arr.shape[1], count=1, dtype="float32",
                        crs=src.crs, transform=src.window_transform(win), compress="deflate", nodata=0)
        DERIVED_DIR.mkdir(parents=True, exist_ok=True)
        with rasterio.open(out, "w", **prof) as dst:
            dst.write(arr, 1)
    return rasterio.open(out)


def apportion(raw: np.ndarray, total: int) -> np.ndarray:
    """Integers proportional to raw that sum exactly to total (largest remainder)."""
    if raw.sum() <= 0:
        raise ValueError("no population pixels inside the district")
    exact = raw / raw.sum() * total
    base = np.floor(exact).astype(np.int64)
    rest = total - base.sum()
    base[np.argsort(-(exact - base))[:rest]] += 1
    return base


def main() -> dict:
    cfg = load_yaml("etl.yaml")
    units = read_units(BASE_LEVELS).reset_index(drop=True)
    districts = read_units(("district",)).set_index("id")
    if districts.population.isna().any():
        raise RuntimeError("district totals missing: run etl.census first")
    with etl_run("population", __file__, params={"rasters": list(RASTERS), "rake_to": RAKE_TO},
                 inputs={"source": SOURCE}) as out:
        with cropped(*RASTERS["pop_total"], cfg["bbox"]) as ref:
            shape, transform = ref.shape, ref.transform
        label = rasterize(((g, i + 1) for i, g in enumerate(units.geom)), out_shape=shape, transform=transform,
                          fill=0, dtype="int32")
        unit_district = np.concatenate([[""], units.district_id.values]).astype(object)

        raw, pix = {}, None
        for feat, (stem, res) in RASTERS.items():
            with cropped(stem, res, cfg["bbox"]) as r:
                if r.shape != shape or r.transform != transform:
                    raise RuntimeError(f"{stem} grid differs from {RASTERS['pop_total'][0]}")
                arr = r.read(1)
            raw[feat] = np.bincount(label.ravel(), weights=arr.ravel(), minlength=len(units) + 1)[1:]
            if pix is None:  # pixels with people inside a base unit
                rows, cols = np.nonzero((arr > 0) & (label > 0))
                pix = pd.DataFrame({"row": rows, "col": cols, "unit": label[rows, cols]})
            pix[feat] = arr[pix.row, pix.col]

        units_out = units[["id", "district_id"]].copy()
        factors = {}
        for feat, col in RAKE_TO.items():
            units_out[feat] = 0
            for d, idx in units_out.groupby("district_id").groups.items():
                total = int(districts.loc[d, col])
                if feat in ("pop_youth_15_24", "pop_women_15_49"):  # no census total: scale with the total factor
                    f = factors[("pop_total", d)]
                    units_out.loc[idx, feat] = np.round(raw[feat][idx] * f).astype(np.int64)
                else:
                    units_out.loc[idx, feat] = apportion(raw[feat][idx], total)
                    factors[(feat, d)] = total / raw[feat][idx].sum()

        eng = get_engine()
        params = []
        for r in units_out.itertuples():
            stats = {
                "youth_15_24_share": {"value": round(r.pop_youth_15_24 / max(r.pop_total, 1), 4), "unit": "share",
                                      "tag": "estimated", "source": SOURCE},
                "women_15_49_share": {"value": round(r.pop_women_15_49 / max(r.pop_total, 1), 4), "unit": "share",
                                      "tag": "estimated", "source": SOURCE},
            }
            params.append(dict(p=int(r.pop_total), f=int(r.pop_women), m=int(r.pop_men), src=SOURCE,
                               stats=json.dumps(stats), id=r.id))
        with eng.begin() as c:
            c.execute(text("""update admin_units set population=:p, pop_female=:f, pop_male=:m, pop_tag='estimated',
                              pop_source=:src, stats = coalesce(stats,'{}'::jsonb) || cast(:stats as jsonb)
                              where id=:id"""), params)
            c.execute(text("""update admin_units u set population=s.p, pop_female=s.f, pop_male=s.m, pop_tag='estimated',
                              pop_source=:src from (select upazila_id, sum(population) p, sum(pop_female) f,
                              sum(pop_male) m from admin_units where is_base_unit group by upazila_id) s
                              where u.id = s.upazila_id and u.level in ('upazila','city_corporation')"""),
                      {"src": SOURCE + " (sum of unions/wards)"})

        # H3 cells: pixel centres -> res-8 cells, raked with the same district factors.
        xs, ys = rasterio.transform.xy(transform, pix.row.values, pix.col.values)
        res = cfg["h3_resolution"]
        pix["h3"] = [h3.latlng_to_cell(y, x, res) for x, y in zip(xs, ys)]
        dist = unit_district[pix.unit.values]
        for feat, col in RAKE_TO.items():
            base = "pop_total" if feat in ("pop_youth_15_24", "pop_women_15_49") else feat
            pix[feat] = pix[feat] * pd.Series(dist).map(lambda d: factors[(base, d)]).values
        cells = pix.groupby("h3")[list(RASTERS)].sum().reset_index()
        cells.to_parquet(H3_OUT, index=False)

        out["base_units"] = len(units_out)
        out["division_total"] = int(units_out.pop_total.sum())
        out["district_check"] = {d: int(v) for d, v in units_out.groupby("district_id").pop_total.sum().items()}
        out["zero_pop_units"] = units_out.loc[units_out.pop_total == 0, "id"].tolist()
        out["h3_cells_with_pop"] = len(cells)
        out["rake_factors_total"] = {d: round(f, 4) for (k, d), f in factors.items() if k == "pop_total"}
    L.info("population loaded: %s", {k: v for k, v in out.items() if k != "zero_pop_units"})
    return out


if __name__ == "__main__":
    main()
