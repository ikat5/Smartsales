"""Shop universe from the Mendeley "Comprehensive Retail Network Dataset for Bangladesh" (DOI 10.17632/mgzvngzng2.1,
CC BY 4.0). Rows without GPS are dropped; the rest are kept when their point falls inside a Sylhet union/ward.
Category fields are anonymised codes in the source (e.g. shpt_6) and are stored as-is.

Public shops have company_id NULL, source 'mendeley', tag real. Loaded by upsert so rows referenced by company
data are never cascaded away on a re-run.
"""
import json
import zipfile

import geopandas as gpd
import h3
import pandas as pd

from etl.common import (BASE_LEVELS, RAW_DIR, REPORTS_DIR, download, etl_run, load_yaml, log, read_units, upsert_gdf)

L = log("etl.shops")
ZIP_URL = "https://data.mendeley.com/public-api/zip/mgzvngzng2/download/1"
CSV = "shop_info_with_geo.csv"
SHA256 = "adddcf1b6436dfd43b988993dd63223ef7e3e05896eca7895226f6b2d7ac0d0d"
ATTR_COLS = ["organizer", "place_nature", "place_name", "freq_type", "shop_style", "shop_importance", "ss_importance",
             "visit_target", "zila", "upazila", "division"]


def load_csv() -> pd.DataFrame:
    import hashlib
    d = RAW_DIR / "mendeley"
    path = d / CSV
    if not path.exists():
        z = download(ZIP_URL, d / "mgzvngzng2-1.zip", min_bytes=10_000_000)
        with zipfile.ZipFile(z) as zf:
            member = next(n for n in zf.namelist() if n.endswith(CSV))
            path.write_bytes(zf.read(member))
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256:
        raise RuntimeError(f"{CSV} checksum differs from Mendeley's published sha256")
    return pd.read_csv(path, low_memory=False, dtype={"shop_code": str})


def main() -> dict:
    cfg = load_yaml("etl.yaml")
    with etl_run("shops", __file__, params={"h3_resolution": cfg["h3_resolution"]},
                 inputs={"dataset": "mendeley:mgzvngzng2.1", "file": CSV, "sha256": SHA256}) as out:
        df = load_csv()
        no_gps = df.latitude.isna() | df.longitude.isna()
        labelled = df.division.eq(cfg["division"]["name"])
        out["rows_total"] = len(df)
        out["rows_missing_gps"] = int(no_gps.sum())
        out["share_missing_gps_all"] = round(float(no_gps.mean()), 4)
        out["rows_labelled_sylhet"] = int(labelled.sum())
        out["share_missing_gps_labelled_sylhet"] = round(float(no_gps[labelled].mean()), 4) if labelled.any() else None

        pts = gpd.GeoDataFrame(df[~no_gps], geometry=gpd.points_from_xy(df.longitude[~no_gps], df.latitude[~no_gps]),
                               crs=4326)
        units = read_units(BASE_LEVELS)[["id", "upazila_id", "geom"]]
        j = gpd.sjoin(pts, units, how="inner", predicate="within").drop(columns="index_right")
        j = j.drop_duplicates("shop_code")
        out["rows_inside_sylhet_units"] = len(j)
        out["labelled_sylhet_but_outside"] = int((labelled[~no_gps] & ~df[~no_gps].shop_code.isin(j.shop_code)).sum())
        out["inside_but_labelled_other"] = int((~j.division.eq(cfg["division"]["name"])).sum())

        res = cfg["h3_resolution"]
        shops = gpd.GeoDataFrame({
            "company_id": None, "source": "mendeley", "ext_id": j.shop_code.values, "name": None,
            "shop_type": j.shop_type.values, "tier": None, "union_or_ward_id": j.id.values,
            "upazila_id": j.upazila_id.values, "h3": [h3.latlng_to_cell(p.y, p.x, res) for p in j.geometry],
            "gps_imputed": False,
            "attrs": [json.dumps({k: (None if pd.isna(v) else v) for k, v in r.items()}) for r in
                      j[ATTR_COLS].to_dict("records")],
            "source_tag": "real",
        }, geometry=j.geometry.values, crs=4326).rename_geometry("geom")
        out["load"] = upsert_gdf(shops, "shops", key=["company_id", "source", "ext_id"], geom_type="POINT",
                                 where_stale="t.company_id is null and t.source = 'mendeley'")
        REPORTS_DIR.mkdir(exist_ok=True)
        (REPORTS_DIR / "shops_etl_summary.json").write_text(json.dumps(out, indent=2, default=str))
    L.info("shops loaded: %s", out)
    return out


if __name__ == "__main__":
    main()
