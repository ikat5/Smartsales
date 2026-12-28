"""The road way from where the SR stands to the market's start point or a shop of today. Mounted under /field.

The position is used for this answer only and never stored: before the check-in and after work the SR is not tracked."""
import logging
from datetime import datetime

import requests
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.clock import now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field import orders
from app.field.attendance import start_places
from app.road_lines import light
from app.security import CompanyCtx, company_for
from app.trade.supply import ROAD, STRAIGHT
from engines.roads import haversine_km

log = logging.getLogger(__name__)
router = APIRouter(tags=["field"])  # included by routers/field.py, which adds the /field prefix


class FromIn(BaseModel):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    shop_id: int | None = None  # None: the place where the market starts


def road_way(a: tuple[float, float], b: tuple[float, float]) -> dict:
    """The shortest road way from a to b (lon, lat). Without an answer from the road server: only the
    straight-line distance, and no path to draw."""
    straight = float(haversine_km(*a, *b))
    # shortcut: the public OSRM server allows about one request a second in all; run our own when many salesmen use the map at once
    url = f"{get_erp_config()['directions_url'].value}/{a[0]:.6f},{a[1]:.6f};{b[0]:.6f},{b[1]:.6f}"
    try:
        r = requests.get(url, params=dict(overview="full", geometries="geojson"),
                         headers={"User-Agent": "field-route-map/1.0"}, timeout=5)
        r.raise_for_status()
        best = r.json()["routes"][0]
        line = light(best["geometry"]["coordinates"])
        return dict(km=round(best["distance"] / 1000, 2), minutes=max(1, round(best["duration"] / 60)), kind=ROAD, path=[list(a), *line, list(b)])
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError) as e:
        log.warning("no road way: %s", type(e).__name__)  # never the message: it holds the position
        return dict(km=round(straight, 2), minutes=None, kind=STRAIGHT, path=[])


@router.post("/sr/directions")
def directions(body: FromIn, c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        to = m = orders._market_or_409(conn, c.id, c.principal.salesman_id, today(at))
        if body.shop_id is None:
            to = next(iter(start_places(m)), m)
        else:
            to = orders._shop_on_market(conn, c.id, m["id"], body.shop_id, c.principal.salesman_id, today(at))
    if to["lon"] is None:
        raise HTTPException(409, "This place has no position on the map yet. Ask your manager to set it.")
    return road_way((body.lon, body.lat), (to["lon"], to["lat"])) | dict(source_tag="estimated")
