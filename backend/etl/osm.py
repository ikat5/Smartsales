"""OSM (Geofabrik Bangladesh PBF, ODbL): POIs, localities, ghats and admin boundary relations for Sylhet.

Stage 1 `extract()` scans the PBF once with pyosmium and caches tagged features inside the Sylhet bbox to
data/derived/osm_features.parquet. Stage 2 `main()` classifies them with the rules in config/etl.yaml and loads
`pois`, `localities` and `ghats`, each assigned to its union/ward. Roads stay in the PBF for `etl.osrm` and `engines.roads`.
"""
import json
import re

import geopandas as gpd
import h3
import osmium
import pandas as pd
from shapely import wkb
from shapely.geometry import box

from etl.common import BASE_LEVELS, DERIVED_DIR, RAW_DIR, download, etl_run, load_yaml, log, read_units, replace_rows

L = log("etl.osm")
PBF = RAW_DIR / "osm" / "bangladesh-latest.osm.pbf"
FEATURES = DERIVED_DIR / "osm_features.parquet"
# `building` is not scanned: Bangladesh has millions of building ways and the POIs we need carry other keys.
KEYS = ("amenity", "shop", "healthcare", "tourism", "place", "man_made", "landuse", "boundary", "crop", "trees")


def extract(bbox: list[float]) -> gpd.GeoDataFrame:
    """Scan the PBF once; keep tagged nodes, open ways and areas whose geometry touches the bbox."""
    if FEATURES.exists() and FEATURES.stat().st_mtime > PBF.stat().st_mtime:
        gdf = gpd.read_parquet(FEATURES)
        gdf["tags"] = gdf.tags.map(json.loads)
        return gdf
    fab = osmium.geom.WKBFactory()
    clip = box(*bbox)
    rows = []
    fp = (osmium.FileProcessor(str(PBF)).with_locations().with_areas(osmium.filter.KeyFilter(*KEYS))
          .with_filter(osmium.filter.KeyFilter(*KEYS)))  # one KeyFilter ORs its keys
    for obj in fp:
        tags = dict(obj.tags)
        try:
            if obj.is_node():
                if not obj.location.valid():
                    continue
                g, oid = fab.create_point(obj), f"n{obj.id}"
            elif obj.is_way():
                if obj.is_closed():
                    continue  # closed ways arrive again as areas
                g, oid = fab.create_linestring(obj), f"w{obj.id}"
            elif obj.is_area():
                g = fab.create_multipolygon(obj)
                oid = ("w" if obj.from_way() else "r") + str(obj.orig_id())
            else:
                continue
        except Exception:  # broken geometry in OSM; skip it
            continue
        geom = wkb.loads(g, hex=True)
        if geom.intersects(clip):
            rows.append({"osm_id": oid, "tags": tags, "geometry": geom})
    gdf = gpd.GeoDataFrame(rows, geometry="geometry", crs=4326)
    FEATURES.parent.mkdir(parents=True, exist_ok=True)
    gdf.assign(tags=gdf.tags.map(json.dumps)).to_parquet(FEATURES)  # JSON text: parquet would widen dicts to structs
    return gdf


def _names(tags: dict) -> str:
    return " ".join(tags.get(k) or "" for k in ("name", "name:en", "name:bn"))


def _match(tags: dict, rule: dict) -> bool:
    if "tags" in rule and not any(tags.get(k) in v for k, v in rule["tags"].items()):
        return False
    if "name_regex" in rule and not re.search(rule["name_regex"], _names(tags), re.I):
        return False
    return True


def classify(feats: gpd.GeoDataFrame, rules: list[dict], field: str) -> pd.Series:
    def first(tags):
        for r in rules:
            if "from_poi" not in r and _match(tags, r):
                return r[field]
        return None
    return feats.tags.map(first)


def admin_relations() -> gpd.GeoDataFrame:
    """Administrative boundary areas from OSM (used for the post-2021 Sylhet City Corporation extent)."""
    f = extract(load_yaml("etl.yaml")["bbox"])
    a = f[f.tags.map(lambda t: t.get("boundary") == "administrative") & f.geom_type.isin(["Polygon", "MultiPolygon"])]
    a = a.assign(name=a.tags.map(lambda t: t.get("name:en") or t.get("name")),
                 name_bn=a.tags.map(lambda t: t.get("name:bn")),
                 admin_level=a.tags.map(lambda t: t.get("admin_level")))
    return a


def _assign_units(points: gpd.GeoDataFrame, units: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    j = gpd.sjoin(points, units[["id", "upazila_id", "geom"]].rename(columns={"id": "union_or_ward_id"}),
                  how="inner", predicate="within")
    return j.drop(columns="index_right")


def main() -> dict:
    cfg = load_yaml("etl.yaml")
    ocfg = cfg["osm"]
    download(ocfg["pbf_url"], PBF, min_bytes=50_000_000)
    with etl_run("osm", __file__, params={"poi_rules": len(ocfg["poi_rules"])},
                 inputs={"pbf": PBF.name, "pbf_bytes": PBF.stat().st_size}) as out:
        feats = extract(cfg["bbox"])
        units = read_units(BASE_LEVELS).set_geometry("geom")
        pts = feats.copy()
        pts["geometry"] = pts.geometry.representative_point()
        pts = _assign_units(pts.set_geometry("geometry"), units)  # keeps only points inside Sylhet base units
        pts["name"] = pts.tags.map(lambda t: (t.get("name:en") or t.get("name") or None))
        pts["category"] = classify(pts, ocfg["poi_rules"], "category")

        pois = pts[pts.category.notna()].copy()
        pois["h3"] = [h3.latlng_to_cell(p.y, p.x, cfg["h3_resolution"]) for p in pois.geometry]
        pois["source_tag"] = "real"
        poi_cols = ["osm_id", "category", "name", "tags", "h3", "union_or_ward_id", "source_tag", "geometry"]
        pois_out = pois[poi_cols].assign(tags=pois.tags.map(json.dumps)).rename_geometry("geom")
        from geoalchemy2 import Geometry
        from sqlalchemy.dialects.postgresql import JSONB
        out["pois"] = replace_rows("pois", pois_out, dtype={"tags": JSONB, "geom": Geometry("POINT", 4326)})
        out["pois_by_category"] = pois.category.value_counts().to_dict()

        ghats = pois[pois.category.eq("ghat")]
        out["ghats"] = replace_rows("ghats", ghats[["osm_id", "name", "union_or_ward_id", "source_tag", "geometry"]]
                                    .rename_geometry("geom"), dtype={"geom": Geometry("POINT", 4326)})

        loc_rules = ocfg["locality_rules"]
        pts["kind"] = classify(pts, loc_rules, "kind")
        for r in loc_rules:  # rules that reuse a POI category
            if "from_poi" in r:
                m = pts.kind.isna() & pts.category.eq(r["from_poi"])
                if "name_regex" in r:
                    m &= pts.tags.map(lambda t: bool(re.search(r["name_regex"], _names(t), re.I)))
                pts.loc[m, "kind"] = r["kind"]
        locs = pts[pts.kind.notna() & pts.name.notna()].copy()
        locs["name_bn"] = locs.tags.map(lambda t: t.get("name:bn"))
        locs["source_tag"] = "real"
        locs = locs.drop_duplicates("osm_id")
        out["localities"] = replace_rows(
            "localities", locs[["osm_id", "name", "name_bn", "kind", "union_or_ward_id", "upazila_id", "source_tag",
                                "geometry"]].rename_geometry("geom"), dtype={"geom": Geometry("POINT", 4326)})
        out["localities_by_kind"] = locs.kind.value_counts().to_dict()
        if out["localities"] - out["localities_by_kind"].get("village", 0) < cfg["localities"]["min_count"]:
            raise ValueError(f"fewer than {cfg['localities']['min_count']} non-village named localities")
    L.info("osm loaded: %s", out)
    return out


if __name__ == "__main__":
    main()
