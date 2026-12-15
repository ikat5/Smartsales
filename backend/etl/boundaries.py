"""Admin units for Sylhet Division: division -> district -> upazila / SCC -> union, pourashava or ward.

Sources
- COD-AB 2025 (HDX, CC BY-IGO): division, 4 districts, 41 upazilas and Sylhet City Corporation (SCC).
- geoBoundaries ADM4 (BBS/OCHA 2020, CC BY 3.0 IGO): union, pourashava and SCC ward 1-27 polygons. These are not
  part of the official COD set, so they are reconciled by name to the BBS geocodes in the COD tabular ADM4 sheet.
  Unmatched polygons are kept with tag `estimated`; everything is logged to reports/union_match.csv.
- Post-2021 SCC extent: COD still has the 27-ward city. If OSM has the extended city (and its wards) it is used;
  otherwise the city is grown by a uniform buffer to the area in etl.yaml `scc_extension` (tag estimated), and
  wards 28-42 are split from the new ring as equal-area sectors (tag estimated).

The ETL fails if an invariant from config/etl.yaml (41 upazilas incl. Osmaninagar, Madhyanagar, Shayestaganj;
42 SCC wards) is not met.
"""
import re

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
from rapidfuzz import fuzz, process
from shapely.geometry import MultiPolygon, Polygon
from sqlalchemy import text

from app.db import get_engine
from etl.common import (BASE_LEVELS, RAW_DIR, REPORTS_DIR, UTM, download, etl_run, load_yaml, log, unzip)

L = log("etl.boundaries")
COD_AB_URL = ("https://data.humdata.org/dataset/401d3fae-4262-48c9-891f-461fd776d49b/resource/"
              "07baa1ae-3fe1-4c63-9c82-5e98908e527b/download/bgd_admin_boundaries.shp.zip")
COD_TAB_URL = ("https://data.humdata.org/dataset/fdf0606c-8a3b-421a-b3e8-903301e5b2ff/resource/"
               "a211d3bc-9273-4b22-89c5-e55eaf91a62b/download/bgd_adminboundaries_tabulardata.xlsx")
GB_URL = ("https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc"
          "/gbOpen/BGD/ADM4/geoBoundaries-BGD-ADM4.geojson")
SRC_COD = "COD-AB Bangladesh 2025 (OCHA/BBS via HDX)"
SRC_GB = "geoBoundaries ADM4 2020 (BBS/OCHA ROAP)"
SRC_OSM = "OpenStreetMap (Geofabrik extract)"


class InvariantError(RuntimeError):
    pass


def norm(name: str) -> str:
    s = name.lower()
    s = re.sub(r"\b(union|paurashava|pourashava|pourasava|parishad|no)\b", " ", s)
    return re.sub(r"[^a-z0-9]+", "", s)


def to_multi(g):
    if isinstance(g, Polygon):
        return MultiPolygon([g])
    if isinstance(g, MultiPolygon):
        return g
    polys = [p for p in getattr(g, "geoms", []) if isinstance(p, (Polygon, MultiPolygon))]
    flat = [q for p in polys for q in (p.geoms if isinstance(p, MultiPolygon) else [p])]
    return MultiPolygon(flat) if flat else None


def load_cod(div_pcode: str):
    z = download(COD_AB_URL, RAW_DIR / "hdx" / "bgd_admin_boundaries.shp.zip", min_bytes=10_000_000)
    d = unzip(z, RAW_DIR / "hdx" / "cod_ab")
    a1 = gpd.read_file(d / "bgd_admin1.shp").query("adm1_pcode == @div_pcode")
    a2 = gpd.read_file(d / "bgd_admin2.shp").query("adm1_pcode == @div_pcode")
    a3 = gpd.read_file(d / "bgd_admin3.shp").query("adm1_pcode == @div_pcode")
    return a1, a2, a3


def check_invariants(units: pd.DataFrame, inv: dict) -> list[str]:
    """Return a list of failures (empty = pass). Used by the ETL and by tests."""
    errs = []
    ups = units[units.level == "upazila"]
    dist_names = units[units.level == "district"].set_index("id").name
    counts = ups.district_id.map(dist_names).value_counts().to_dict()
    for d, n in inv["upazilas_per_district"].items():
        if counts.get(d, 0) != n:
            errs.append(f"{d}: expected {n} upazilas, found {counts.get(d, 0)}")
    total = sum(inv["upazilas_per_district"].values())
    if len(ups) != total:
        errs.append(f"expected {total} upazilas, found {len(ups)}")
    names = {norm(n) for n in ups.name}
    for must in inv["must_have_upazilas"]:
        if norm(must) not in names:
            errs.append(f"missing upazila {must}")
    wards = units[(units.level == "ward") & units.parent_id.isin(units[units.level == "city_corporation"].id)]
    nums = set(wards.name.str.extract(r"(\d+)")[0].dropna().astype(int))
    if len(wards) != inv["scc_wards"] or nums != set(range(1, inv["scc_wards"] + 1)):
        errs.append(f"SCC wards: expected 1..{inv['scc_wards']}, found {sorted(nums)}")
    lo, hi = inv["scc_new_wards"]
    if not set(range(lo, hi + 1)) <= nums:
        errs.append(f"SCC wards {lo}-{hi} missing")
    return errs


def match_unions(gb: gpd.GeoDataFrame, tab: pd.DataFrame, min_score: int) -> pd.DataFrame:
    """Greedy one-to-one name match per district. Returns gb rows with matched tabular columns."""
    out = []
    for dist, g in gb.groupby("district"):
        t = tab[tab.district == dist].reset_index(drop=True)
        g = g.reset_index(drop=True)
        if t.empty:
            out.append(g.assign(ADM4_PCODE=None, ADM4_EN=None, ADM3_PCODE=None, ADM3_EN=None, score=0.0))
            continue
        name_sc = process.cdist(g.nname.tolist(), t.nname.tolist(), scorer=fuzz.ratio).astype(float)
        # Prefer candidates whose old (BBS 2020) upazila name agrees with the polygon's COD 2025 upazila.
        agree = process.cdist(g.upazila_name.map(norm).tolist(), t.ADM3_EN.map(norm).tolist(), scorer=fuzz.ratio) >= 85
        sc = name_sc + 5 * agree
        res = [None] * len(g)
        while True:
            i, j = np.unravel_index(np.argmax(sc), sc.shape)
            if sc[i, j] < min_score:
                break
            if name_sc[i, j] < min_score:  # upazila bonus alone must not carry a weak name match
                sc[i, j] = -1
                continue
            res[i] = (j, name_sc[i, j])
            sc[i, :] = -1
            sc[:, j] = -1
        for i, row in g.iterrows():
            rec = row.to_dict()
            if res[i]:
                tr = t.iloc[res[i][0]]
                rec.update(ADM4_PCODE=tr.ADM4_PCODE, ADM4_EN=tr.ADM4_EN, ADM3_PCODE=tr.ADM3_PCODE, ADM3_EN=tr.ADM3_EN,
                           score=res[i][1])
            else:
                rec.update(ADM4_PCODE=None, ADM4_EN=None, ADM3_PCODE=None, ADM3_EN=None, score=0.0)
            out.append(rec)
    return gpd.GeoDataFrame(pd.DataFrame(out), geometry="geometry", crs=gb.crs)


def grow_extent(old_ll, clip_ll, target_km2: float):
    """Uniform outward buffer of the old city, clipped to its neighbouring upazilas, sized to target_km2."""
    old, clip = (gpd.GeoSeries([g], crs=4326).to_crs(UTM).iloc[0] for g in (old_ll, clip_ll))
    lo, hi = 0.0, 20_000.0
    for _ in range(40):
        mid = (lo + hi) / 2
        if old.buffer(mid).intersection(clip).area / 1e6 < target_km2:
            lo = mid
        else:
            hi = mid
    grown = old.buffer(hi).intersection(clip).union(old)
    return gpd.GeoSeries([grown], crs=UTM).to_crs(4326).iloc[0], round(hi)


def scc_extent(cod_scc, neighbours_ll, ext_cfg: dict):
    """Post-2021 SCC extent: OSM relation if present, else grown from the COD city. Returns (extent, source, osm wards)."""
    from etl.osm import admin_relations
    rel = admin_relations()
    cand = rel[rel.name.fillna("").str.contains(r"sylhet\s+city", case=False, regex=True)
               | rel.name_bn.fillna("").str.contains("সিলেট সিটি")]
    old = cod_scc.geometry.iloc[0]
    old_km2 = gpd.GeoSeries([old], crs=4326).to_crs(UTM).area.iloc[0] / 1e6
    if len(cand):
        best = cand.to_crs(UTM).area.idxmax()
        g = cand.loc[best].geometry
        if gpd.GeoSeries([g], crs=4326).to_crs(UTM).area.iloc[0] / 1e6 > old_km2 * 1.2:
            city = gpd.GeoSeries([g], crs=4326).to_crs(UTM).iloc[0]
            w = rel[rel.name.fillna("").str.contains(r"ward", case=False)].copy()
            w = w[w.to_crs(UTM).geometry.representative_point().within(city).values]
            w["num"] = w.name.str.extract(r"(\d+)")[0].astype(float)
            return g, "osm", w
    if ext_cfg["value"] <= old_km2:
        raise InvariantError("scc_extension.value is not larger than the COD city area")
    grown, dist = grow_extent(old, neighbours_ll, ext_cfg["value"])
    L.warning("No post-2021 SCC boundary in COD-AB or OSM; grew the 27-ward city by %s m to %s km2 (estimated)",
              dist, ext_cfg["value"])
    return grown, "grown", gpd.GeoDataFrame(columns=["num", "geometry"], geometry="geometry", crs=4326)


def split_new_wards(extent, wards_1_27: gpd.GeoDataFrame, first: int, last: int) -> gpd.GeoDataFrame:
    """Split (expanded SCC minus wards 1-27) into equal-area angular sectors around the old city centre.

    shortcut: sector split is a placeholder geometry, tagged estimated; replace with the official SCC ward map.
    """
    n = last - first + 1
    old = wards_1_27.to_crs(UTM).union_all()
    ring = gpd.GeoSeries([extent], crs=4326).to_crs(UTM).iloc[0].difference(old)
    if ring.area < 1e6:
        raise InvariantError("SCC expansion area not found (OSM has no post-2021 SCC boundary); cannot build wards 28-42")
    ring_ll = gpd.GeoSeries([ring], crs=UTM).to_crs(4326).iloc[0]
    cells = list(h3.geo_to_cells(ring_ll.__geo_interface__, 11))
    cc = gpd.GeoDataFrame(geometry=[Polygon([(lng, lat) for lat, lng in h3.cell_to_boundary(c)]) for c in cells],
                          crs=4326).to_crs(UTM)
    c0 = old.centroid
    pts = cc.geometry.centroid
    ang = (np.degrees(np.arctan2(pts.x - c0.x, pts.y - c0.y)) + 360) % 360  # clockwise from north
    order = np.argsort(ang.values)
    cum = np.cumsum(cc.area.values[order]) / cc.area.sum()
    sector = np.empty(len(cc), dtype=int)
    sector[order] = np.minimum((cum * n).astype(int), n - 1)
    cc["num"] = sector + first
    parts = cc.dissolve("num").geometry.map(lambda g: g.intersection(ring))
    return gpd.GeoDataFrame({"num": parts.index}, geometry=parts.values, crs=UTM).to_crs(4326)


UPSERT = text("""
insert into admin_units (id, level, name, name_bn, bbs_code, cod_pcode, parent_id, district_id, upazila_id, zone,
  is_base_unit, area_km2, geom_tag, geom_source, geom, centroid, stats)
select id, level, name, name_bn, bbs_code, cod_pcode, parent_id, district_id, upazila_id, zone, is_base_unit,
  area_km2, geom_tag, geom_source, geom, ST_PointOnSurface(geom), '{}'::jsonb from _stage_admin_units
order by case level when 'division' then 0 when 'district' then 1 when 'upazila' then 2
  when 'city_corporation' then 2 else 3 end
on conflict (id) do update set level=excluded.level, name=excluded.name, name_bn=excluded.name_bn,
  bbs_code=excluded.bbs_code, cod_pcode=excluded.cod_pcode, parent_id=excluded.parent_id,
  district_id=excluded.district_id, upazila_id=excluded.upazila_id, zone=excluded.zone,
  is_base_unit=excluded.is_base_unit, area_km2=excluded.area_km2, geom_tag=excluded.geom_tag,
  geom_source=excluded.geom_source, geom=excluded.geom, centroid=excluded.centroid
""")


def build(cfg: dict) -> tuple[gpd.GeoDataFrame, pd.DataFrame]:
    div = cfg["division"]
    a1, a2, a3 = load_cod(div["cod_pcode"])
    zones = load_yaml("zones.yaml")
    zone_of_district = {d: z for z, v in zones["zones"].items() for d in v["districts"]}

    rows = []
    division = a1.iloc[0]
    rows.append(dict(id=division.adm1_pcode, level="division", name=division.adm1_name, name_bn=division.adm1_name1,
                     bbs_code=division.adm1_srcid, cod_pcode=division.adm1_pcode, parent_id=None, district_id=None,
                     upazila_id=None, zone=None, is_base_unit=False, geom_tag="real", geom_source=SRC_COD,
                     geometry=division.geometry))
    for r in a2.itertuples():
        rows.append(dict(id=r.adm2_pcode, level="district", name=r.adm2_name, name_bn=r.adm2_name1, bbs_code=r.adm2_srcid,
                         cod_pcode=r.adm2_pcode, parent_id=r.adm1_pcode, district_id=r.adm2_pcode, upazila_id=None,
                         zone=zone_of_district.get(r.adm2_name), is_base_unit=False, geom_tag="real",
                         geom_source=SRC_COD, geometry=r.geometry))
    is_city = a3.adm3_name.str.contains("City Corporation")
    for r in a3.itertuples():
        level = "city_corporation" if "City Corporation" in r.adm3_name else "upazila"
        zone = zones["upazila_overrides"].get(r.adm3_name, zone_of_district.get(r.adm2_name))
        rows.append(dict(id=r.adm3_pcode, level=level, name=r.adm3_name, name_bn=r.adm3_name1, bbs_code=r.adm3_srcid,
                         cod_pcode=r.adm3_pcode, parent_id=r.adm2_pcode, district_id=r.adm2_pcode,
                         upazila_id=r.adm3_pcode, zone=zone, is_base_unit=False, geom_tag="real",
                         geom_source=SRC_COD, geometry=r.geometry))
    scc = a3[is_city]

    # ---- union / pourashava / ward polygons (geoBoundaries) and BBS codes (COD tabular ADM4) ----
    tab_f = download(COD_TAB_URL, RAW_DIR / "hdx" / "bgd_adminboundaries_tabulardata.xlsx")
    tab = pd.read_excel(tab_f, sheet_name="ADM4")
    tab = tab[tab.ADM1_EN.eq(div["name"])].copy()
    tab["district"] = tab.ADM2_EN.map(lambda n: cfg["district_aliases"].get(n, n))
    tab["nname"] = tab.ADM4_EN.map(norm)

    gb_f = download(GB_URL, RAW_DIR / "geoboundaries" / "geoBoundaries-BGD-ADM4.geojson", min_bytes=10_000_000)
    gb = gpd.read_file(gb_f, bbox=tuple(cfg["bbox"]))
    gbu = gb.to_crs(UTM)
    div_u = gpd.GeoSeries([division.geometry], crs=4326).to_crs(UTM).iloc[0]
    gb = gb[gbu.representative_point().within(div_u).values].copy()
    # Each polygon's COD 2025 district/upazila = largest overlap.
    ov = gpd.overlay(gb.to_crs(UTM)[["shapeID", "geometry"]], a3.to_crs(UTM)[["adm3_pcode", "adm3_name", "adm2_name",
                     "geometry"]], how="intersection", keep_geom_type=True)
    ov["a"] = ov.area
    best = ov.sort_values("a").drop_duplicates("shapeID", keep="last").set_index("shapeID")
    gb["district"] = gb.shapeID.map(best.adm2_name)
    gb["upazila_pcode"] = gb.shapeID.map(best.adm3_pcode)
    gb["upazila_name"] = gb.shapeID.map(best.adm3_name).fillna("")
    gb["nname"] = gb.shapeName.map(norm)
    m = match_unions(gb, tab, cfg["union_match"]["min_score"])

    log_rows = []
    for r in m.itertuples():
        log_rows.append(dict(side="geometry", gb_shape_id=r.shapeID, gb_name=r.shapeName, district=r.district,
                             cod_upazila=r.upazila_name, bbs_code=r.ADM4_PCODE, bbs_name=r.ADM4_EN,
                             bbs_upazila_2020=r.ADM3_EN, score=round(r.score, 1),
                             status="matched" if r.ADM4_PCODE else "unmatched_geometry_estimated"))
    matched_codes = set(m.ADM4_PCODE.dropna())
    for r in tab[~tab.ADM4_PCODE.isin(matched_codes)].itertuples():
        log_rows.append(dict(side="bbs_code", gb_shape_id=None, gb_name=None, district=r.district, cod_upazila=None,
                             bbs_code=r.ADM4_PCODE, bbs_name=r.ADM4_EN, bbs_upazila_2020=r.ADM3_EN, score=None,
                             status="unmatched_code_no_geometry"))

    # ---- SCC: wards 1-27 from geoBoundaries, wards 28-42 from the OSM extent ----
    is_ward = m.ADM4_EN.fillna(m.shapeName).str.match(r"ward", case=False)
    wards = m[is_ward].copy()
    scc_u = scc.to_crs(UTM).geometry.iloc[0]
    neighbours = a3[~is_city & a3.to_crs(UTM).intersects(scc_u.buffer(100)).values]
    extent, extent_src, osm_wards = scc_extent(scc, neighbours.union_all().union(scc.geometry.iloc[0]),
                                               cfg["scc_extension"])
    lo, hi = cfg["invariants"]["scc_new_wards"]
    new = osm_wards[osm_wards.num.between(lo, hi)] if len(osm_wards) else osm_wards
    if len(new) and set(new.num.astype(int)) == set(range(lo, hi + 1)):
        new_w = new.dissolve("num").reset_index()[["num", "geometry"]]
        new_tag, new_src = "real", SRC_OSM + " ward polygons"
    else:
        new_w = split_new_wards(extent, wards, lo, hi)
        ext_src = SRC_OSM + " SCC extent" if extent_src == "osm" else (
            f"27-ward COD city grown by a uniform buffer to {cfg['scc_extension']['value']} km2 "
            f"({cfg['scc_extension']['source']})")
        new_tag, new_src = "estimated", (ext_src + "; minus wards 1-27, split into equal-area sectors "
                                         "(ward numbering estimated)")
    for r in new_w.itertuples():
        log_rows.append(dict(side="geometry", gb_shape_id=None, gb_name=None, district="Sylhet",
                             cod_upazila=scc.adm3_name.iloc[0], bbs_code=None, bbs_name=f"Ward No-{int(r.num):02d}",
                             bbs_upazila_2020=None, score=None, status=f"scc_new_ward_{new_tag}"))

    # SCC extent is cut out of every other unit so base units partition the division.
    extent_u = gpd.GeoSeries([extent], crs=4326).to_crs(UTM).iloc[0]
    others = m[~is_ward].copy()
    ou = others.to_crs(UTM)
    inside = ou.intersection(extent_u).area / ou.area
    absorbed = inside >= cfg["union_match"]["absorbed_share"]
    for r in others[absorbed.values].itertuples():
        log_rows.append(dict(side="geometry", gb_shape_id=r.shapeID, gb_name=r.shapeName, district=r.district,
                             cod_upazila=r.upazila_name, bbs_code=r.ADM4_PCODE, bbs_name=r.ADM4_EN,
                             bbs_upazila_2020=r.ADM3_EN, score=None, status="absorbed_into_scc"))
    others = others[~absorbed.values].copy()
    clipped = inside[~absorbed].values > 0.001
    others["geom_clipped"] = clipped
    others["geometry"] = others.to_crs(UTM).geometry.difference(extent_u).to_crs(4326).values

    scc_id = scc.adm3_pcode.iloc[0]
    sylhet_district = scc.adm2_pcode.iloc[0]
    upz = {r.adm3_pcode: r for r in a3.itertuples()}
    for r in others.itertuples():
        name = r.ADM4_EN or r.shapeName
        level = "pourashava" if re.search(r"paurashava|pourashava", name, re.I) else "union"
        u = upz.get(r.upazila_pcode)
        rows.append(dict(id=r.ADM4_PCODE or f"GB-{r.shapeID[-16:]}", level=level, name=name, name_bn=None,
                         bbs_code=r.ADM4_PCODE, cod_pcode=None, parent_id=r.upazila_pcode,
                         district_id=u.adm2_pcode if u else None, upazila_id=r.upazila_pcode,
                         zone=zones["upazila_overrides"].get(u.adm3_name, zone_of_district.get(u.adm2_name)) if u else None,
                         is_base_unit=True, geom_tag="real" if r.ADM4_PCODE and not r.geom_clipped else "estimated",
                         geom_source=SRC_GB + (" (matched to BBS geocode)" if r.ADM4_PCODE else " (no BBS code match)")
                         + ("; SCC 2021 extent removed" if r.geom_clipped else ""), geometry=r.geometry))
    for r in wards.itertuples():
        num = int(re.search(r"(\d+)", r.ADM4_EN or r.shapeName).group(1))
        geom = gpd.GeoSeries([r.geometry], crs=4326).to_crs(UTM).iloc[0].intersection(extent_u.buffer(50))
        rows.append(dict(id=r.ADM4_PCODE or f"SCC-W{num:02d}", level="ward", name=f"SCC Ward {num:02d}", name_bn=None,
                         bbs_code=r.ADM4_PCODE, cod_pcode=None, parent_id=scc_id, district_id=sylhet_district,
                         upazila_id=scc_id, zone=zone_of_district.get("Sylhet"), is_base_unit=True,
                         geom_tag="real" if r.ADM4_PCODE else "estimated", geom_source=SRC_GB,
                         geometry=gpd.GeoSeries([geom], crs=UTM).to_crs(4326).iloc[0]))
    for r in new_w.itertuples():
        rows.append(dict(id=f"SCC-W{int(r.num):02d}", level="ward", name=f"SCC Ward {int(r.num):02d}", name_bn=None,
                         bbs_code=None, cod_pcode=None, parent_id=scc_id, district_id=sylhet_district,
                         upazila_id=scc_id, zone=zone_of_district.get("Sylhet"), is_base_unit=True, geom_tag=new_tag,
                         geom_source=new_src, geometry=r.geometry))

    units = gpd.GeoDataFrame(pd.DataFrame(rows), geometry="geometry", crs=4326)
    # The SCC unit takes the post-2021 extent.
    units.loc[units.id == scc_id, "geometry"] = gpd.GeoSeries([extent], crs=4326).values
    if extent_src == "osm":
        units.loc[units.id == scc_id, "geom_source"] = SRC_OSM + " (post-2021 SCC extent)"
    else:
        units.loc[units.id == scc_id, ["geom_tag", "geom_source"]] = [
            "estimated", f"COD 27-ward city grown to {cfg['scc_extension']['value']} km2 (see etl.yaml scc_extension)"]
    units["geometry"] = units.geometry.map(to_multi)
    units = units[units.geometry.notna() & ~units.geometry.is_empty].copy()
    uu = units.to_crs(UTM)
    units["area_km2"] = (uu.area / 1e6).round(4)
    return units, pd.DataFrame(log_rows)


def main() -> dict:
    cfg = load_yaml("etl.yaml")
    with etl_run("boundaries", __file__, params={"invariants": cfg["invariants"], "union_match": cfg["union_match"]},
                 inputs={"cod_ab": COD_AB_URL, "geoboundaries": GB_URL, "cod_tabular": COD_TAB_URL}) as out:
        units, match_log = build(cfg)
        REPORTS_DIR.mkdir(exist_ok=True)
        match_log.to_csv(REPORTS_DIR / "union_match.csv", index=False)
        errs = check_invariants(units, cfg["invariants"])
        if errs:
            raise InvariantError("; ".join(errs))
        from geoalchemy2 import Geometry
        stage = units.rename_geometry("geom")
        with get_engine().begin() as c:
            c.execute(text("drop table if exists _stage_admin_units"))
            stage.to_postgis("_stage_admin_units", c, index=False, dtype={"geom": Geometry("MULTIPOLYGON", 4326)})
            c.execute(UPSERT)
            stale = c.execute(text("select id from admin_units where id not in (select id from _stage_admin_units)")).all()
            if stale:  # remove units that no longer exist; fails loudly if something still references them
                c.execute(text("delete from admin_units where id = any(:ids)"), {"ids": [s[0] for s in stale]})
            c.execute(text("drop table _stage_admin_units"))
        base = units[units.level.isin(BASE_LEVELS)]
        out["units_by_level"] = units.level.value_counts().to_dict()
        out["base_units_with_bbs_code"] = int(base.bbs_code.notna().sum())
        out["base_units"] = len(base)
        out["match_status"] = match_log.status.value_counts().to_dict()
        geo = match_log[match_log.side == "geometry"]
        out["union_ward_match_rate"] = round(float((geo.status == "matched").sum()) /
                                             max(1, int(geo.status.isin(["matched", "unmatched_geometry_estimated"]).sum())), 4)
    L.info("admin_units loaded: %s", out)
    return out


if __name__ == "__main__":
    main()
