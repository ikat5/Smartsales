"""Public boundaries and unit names for maps and filters (Phase 5). No company rows.

Boundaries are simplified once per ETL version and kept in data/derived/geo/<version>/<level>.json, so maps
open without a database round trip. Tags: `geom_tag` (boundary) and `pop_tag` (population) per unit.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import text

from app.config import DERIVED_DIR
from app.db import get_engine
from app.geo_place import describe
from app.ratelimit import Limit
from app.security import Principal, current_user
from engines.data import REF_FP

router = APIRouter(prefix="/geo", tags=["geo"])
PLACES = Limit(3000, 3600)  # lookups an hour on the whole site: the sign-up page asks without a sign-in
Level = Literal["division", "district", "upazila", "city_corporation", "union_or_ward"]
LEVEL_SQL = {"division": "level = 'division'", "district": "level = 'district'", "upazila": "level = 'upazila'",
             "city_corporation": "level = 'city_corporation'",  # wards belong to it, not to an upazila
             "union_or_ward": "is_base_unit"}
TOLERANCE_DEG = {"division": 0.003, "district": 0.002, "upazila": 0.001, "city_corporation": 0.0005, "union_or_ward": 0.0005}  # ~50-300 m


@lru_cache(maxsize=1)
def _version() -> str:
    with get_engine().connect() as c:
        return re.sub(r"[^0-9A-Za-z]", "", str(c.execute(text(REF_FP)).scalar()))


@lru_cache(maxsize=8)
def _payload(level: str, geometry: bool) -> bytes:
    d = DERIVED_DIR / "geo" / _version()
    f = d / f"{level}{'' if geometry else '_list'}.json"
    if f.exists():
        return f.read_bytes()
    geom = f"st_asgeojson(st_simplifypreservetopology(geom, {TOLERANCE_DEG[level]}), 5)" if geometry else "null"
    with get_engine().connect() as c:
        rows = c.execute(text(f"""select id, name, name_bn, level, district_id, upazila_id, zone, population,
            pop_tag, geom_tag, round(st_x(centroid)::numeric, 5) lon, round(st_y(centroid)::numeric, 5) lat,
            {geom} g from admin_units where {LEVEL_SQL[level]} and geom is not null and centroid is not null order by id""")).mappings().all()
    feats = [{"type": "Feature", "id": r["id"], "geometry": json.loads(r["g"]) if r["g"] else None,
              "properties": {k: (float(r[k]) if k in ("lon", "lat") else r[k]) for k in r if k != "g"}} for r in rows]
    out = json.dumps({"type": "FeatureCollection", "level": level, "features": feats}, separators=(",", ":")).encode()
    d.mkdir(parents=True, exist_ok=True)
    f.write_bytes(out)
    return out


@lru_cache(maxsize=1)
def _districts() -> dict:
    out = {}
    for lv in ("upazila", "union_or_ward"):
        for f in json.loads(_payload(lv, False))["features"]:
            out[f["id"]] = f["properties"]["district_id"]
    return out


def district_of(unit_id: str | None) -> str | None:
    return _districts().get(unit_id)


@router.get("/units")
def units(level: Level = "district", geometry: bool = True, _: Principal = Depends(current_user)):
    """GeoJSON FeatureCollection of one level; `geometry=false` gives names, parents and centroids only."""
    return Response(_payload(level, geometry), media_type="application/json",
                    headers={"Cache-Control": "private, max-age=86400"})


@router.get("/place")
def place(response: Response, lon: float = Query(ge=-180, le=180), lat: float = Query(ge=-90, le=90)):
    """The area and the nearest known place of a point, to fill a form. Public: a new shop has no account yet. The point is not stored."""
    if PLACES.full("site"):
        raise HTTPException(429, "Too many place lookups at the moment. Write the address by hand.")
    PLACES.add("site")
    with get_engine().connect() as c:
        out = describe(c, lon, lat)
    response.headers["Cache-Control"] = "private, max-age=86400"  # boundaries change once in years
    return out
