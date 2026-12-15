"""2022 Sylhet flood water extent (UNOSAT FL20220525BGD, CC BY-SA) into flood_polygons (parts touching the division).

Layers listed in config/etl.yaml `flood` are exploded into parts and filtered by area (no simplification: it
 takes minutes on the giant connected flood part with thousands of holes). Used for the
`monsoon` road graph (Phase 4) and the haor/flood-prone flag in h3_features.
"""
import zipfile

import geopandas as gpd
import pandas as pd
import shapely
from geoalchemy2 import Geometry

from etl.common import RAW_DIR, UTM, download, etl_run, load_yaml, log, read_units, replace_rows
from etl.boundaries import to_multi

L = log("etl.flood")
SOURCE = "UNOSAT FL20220525BGD satellite-detected flood water (HDX, CC BY-SA)"


def layer_path(zip_path, stem: str):
    out = RAW_DIR / "unosat" / "shp"
    with zipfile.ZipFile(zip_path) as z:
        for n in z.namelist():
            if f"/{stem}." in n and not (out / n).exists():
                z.extract(n, out)
    return next(out.rglob(f"{stem}.shp"))


def main() -> dict:
    cfg = load_yaml("etl.yaml")
    fc = cfg["flood"]
    z = download(fc["url"], RAW_DIR / "unosat" / "FL20220525BGD_SHP.zip", min_bytes=100_000_000, timeout=1800)
    div = read_units(("division",)).geom.iloc[0]
    shapely.prepare(div)
    with etl_run("flood", __file__, params={k: v for k, v in fc.items() if k != "url"}, inputs={"url": fc["url"]}) as out:
        parts = []
        for layer in fc["layers"]:
            g = gpd.read_file(layer_path(z, layer["file"]), bbox=tuple(cfg["bbox"])).to_crs(4326)
            g = g[g.Water_Clas.fillna("Flood Water").str.contains("Flood", case=False)]
            # Keep whole parts that touch the division; clipping the giant connected flood part takes hours.
            geoms = g.geometry.explode(index_parts=False).values
            p = gpd.GeoDataFrame(geometry=geoms[shapely.intersects(div, geoms)], crs=4326).to_crs(UTM)
            p = p[p.geom_type == "Polygon"]
            p = p[p.area / 1e6 >= fc["min_part_km2"]]
            p["observed_date"] = pd.Timestamp(layer["date"]).date()
            out[layer["file"]] = {"parts": len(p), "km2": round(float(p.area.sum() / 1e6), 1)}
            parts.append(p)
        f = pd.concat(parts, ignore_index=True).to_crs(4326)
        f["geometry"] = f.geometry.map(to_multi)
        f = gpd.GeoDataFrame(f.assign(event=fc["event"], source=SOURCE, source_tag="real"), geometry="geometry",
                             crs=4326).rename_geometry("geom")
        out["rows"] = replace_rows("flood_polygons", f, where="event = :e", params={"e": fc["event"]},
                                   dtype={"geom": Geometry("MULTIPOLYGON", 4326)})
    L.info("flood_polygons loaded: %s", out)
    return out


if __name__ == "__main__":
    main()
