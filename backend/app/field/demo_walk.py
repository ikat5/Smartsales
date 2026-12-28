"""The salesman's route map, and click mode, in which a tap on it moves the salesman. Mounted under /field.

Click mode (profile `demo_walk`) is off until it is turned on for a company: then a tap stands in for the phone's GPS. Everything a click writes
is tagged `simulated`, so no page shows it as a real position, and a reset removes only those rows."""
import json
from datetime import date, datetime, time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import text

from app.clock import DHAKA, now, today
from app.db import get_engine
from app.field import orders
from app.field.attendance import check_in_sr, on_list, start_places, today_market
from app.field.breach_api import sync_breach
from app.field.sr_day import sr_with_plan
from app.pictures import SHOP
from app.road_lines import shop_lines
from app.security import CompanyCtx, company_for, writable_company
from app.trade.supply import stored_chain

router = APIRouter(tags=["field"])  # included by routers/field.py, which adds the /field prefix
SR = Depends(company_for("sr"))
TAG = "simulated"


class DemoIn(BaseModel):
    on: bool


class StepIn(BaseModel):
    """A shop of today's market, or a point on the map."""
    shop_id: int | None = None
    lon: float | None = Field(None, ge=-180, le=180)
    lat: float | None = Field(None, ge=-90, le=90)

    @model_validator(mode="after")
    def _one_place(self):
        if (self.shop_id is None) == (self.lon is None or self.lat is None):
            raise ValueError("Send either shop_id, or lon and lat.")
        return self


def demo_on(conn, cid) -> bool:
    return bool(conn.execute(text("select coalesce((profile->>'demo_walk')::boolean, false) from companies where id = :c"), {"c": cid}).scalar())


def _need_demo(conn, cid) -> None:
    if not demo_on(conn, cid):
        raise HTTPException(403, "Tap to move is off for your company. Use the Shops page; your phone gives the position.")


def _today(cid, sid, day: date) -> dict:
    return dict(c=cid, s=sid, d=day, t=TAG, lo=datetime.combine(day, time.min, DHAKA), hi=datetime.combine(day, time.max, DHAKA))


@router.put("/settings/demo-mode")
def set_demo(body: DemoIn, c: CompanyCtx = Depends(writable_company)):
    with get_engine().begin() as conn:
        conn.execute(text("update companies set profile = coalesce(profile, '{}'::jsonb) || jsonb_build_object('demo_walk', cast(:v as boolean)) where id = :c"),
                     {"v": body.on, "c": c.id})
    return body


@router.get("/sr/route-map")
def route_map(c: CompanyCtx = Depends(sr_with_plan), at: datetime = Depends(now)):
    return day_map(c.id, c.principal.salesman_id, today(at))


def day_map(cid, sid: int, day: date) -> dict:
    """Today's market, its shops in route order with their visit status, and the points stored today."""
    with get_engine().connect() as conn:  # given back before the road server is asked, which can take seconds
        out, m, fence, shops, path = _day_rows(conn, cid, sid, day)
    if m is None:
        return out
    stored, routes = stored_chain(cid)[0], {}
    for s in shops:
        routes.setdefault(s["route_id"], []).append((s["id"], s["lon"], s["lat"]))
    done = sorted((s for s in shops if s["visited_at"]), key=lambda s: s["visited_at"])
    lines = shop_lines([[(s["id"], s["lon"], s["lat"]) for s in done], *routes.values()], stored)
    return out | dict(market=dict(name=m["name"], lon=m["lon"], lat=m["lat"], fence=fence and json.loads(fence)), path=[dict(x) for x in path],
                      start=next(iter(start_places(m)), None), shops=[{k: v for k, v in x.items() if k != "route_id"} | dict(visited=x["visited_at"] is not None) for x in shops],
                      plan_paths=lines[1:], visit_path=lines[0])  # the roads between the shops, in route order


def _day_rows(conn, cid, sid: int, day: date) -> tuple:
    p = _today(cid, sid, day)
    m = today_market(conn, cid, sid, day)
    out = dict(demo=demo_on(conn, cid), market=None, shops=[], path=[])
    if m is None:
        return out, None, None, [], []
    fence = conn.execute(text("select st_asgeojson(fence, 6) from markets where id = :m and company_id = :c"), p | dict(m=m["id"])).scalar()
    shops = conn.execute(text("""select r.id route_id, s.id, coalesce(s.name, s.ext_id) as name, st_x(s.geom) lon, st_y(s.geom) lat, u.name area,
            (select min(v.visit_ts) from visits v where v.company_id = :c and v.salesman_id = :s and v.shop_id = s.id and v.visit_ts between :lo and :hi) visited_at,
            (select case when v.left_at is null then 'open' when v.productive then 'ordered' else 'no_order' end from visits v where v.company_id = :c
             and v.salesman_id = :s and v.shop_id = s.id and v.visit_ts between :lo and :hi order by v.visit_ts desc limit 1) result, z0.moved_from, coalesce(z0.missed_days, 0) missed_days, """ + SHOP + """ picture
        from routes r join route_shops rs on rs.route_id = r.id and rs.company_id = r.company_id join shops s on s.id = rs.shop_id
        left join admin_units u on u.id = s.union_or_ward_id left join sr_day_shops z0 on z0.salesman_id = :s and z0.day = :d and z0.shop_id = s.id
        where r.company_id = :c and s.geom is not null and """ + on_list("s", "d", "m") + " order by z0.pos nulls last, r.market_id <> :m, r.id, rs.seq"), p | dict(m=m["id"])).mappings().all()
    path = conn.execute(text("""select ts, st_x(point) lon, st_y(point) lat, accuracy_m accuracy, heading_deg heading, speed_mps speed from location_pings
        where company_id = :c and salesman_id = :s and ts between :lo and :hi order by ts, id"""), p).mappings().all()
    return out, m, fence, shops, path


@router.post("/sr/demo/step")
def demo_step(body: StepIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    """Move the salesman to the clicked place. The first click of the day also checks in at the market's start point."""
    day, sid = today(at), c.principal.salesman_id
    p = _today(c.id, sid, day)
    with get_engine().begin() as conn:
        _need_demo(conn, c.id)
        m = orders._market_or_409(conn, c.id, sid, day)
        lon, lat = body.lon, body.lat
        if body.shop_id is not None:
            shop = orders._shop_on_market(conn, c.id, m["id"], body.shop_id, sid, day)
            lon, lat = shop["lon"], shop["lat"]
            if lon is None:
                raise HTTPException(409, "This shop has no position on the map.")
        check_in_sr(conn, c.id, sid, m["lon"], m["lat"], at, day, TAG)
        conn.execute(text("""insert into location_pings (company_id, salesman_id, ts, point, accuracy_m, source_tag)
            values (:c, :s, :at, st_setsrid(st_makepoint(:x, :y), 4326), 0, :t)"""), p | dict(at=at, x=lon, y=lat))
        conn.execute(text("""update visits set left_at = :at where company_id = :c and salesman_id = :s and source_tag = :t and left_at is null
            and visit_ts between :lo and :hi and shop_id is distinct from cast(:shop as int)"""), p | dict(at=at, shop=body.shop_id))
        visit = orders.open_visit(conn, c.id, sid, body.shop_id, lon, lat, at, day, TAG) if body.shop_id is not None else None
        sync_breach(conn, c.id, sid, day, at, TAG, all_day=True)  # a presentation may run in the evening
    return {"lon": lon, "lat": lat, "visit_id": visit and visit["id"]}


@router.post("/sr/demo/reset")
def demo_reset(c: CompanyCtx = SR, at: datetime = Depends(now)):
    """Remove this salesman's simulated rows of today, to show the day again from the start."""
    p = _today(c.id, c.principal.salesman_id, today(at))
    with get_engine().begin() as conn:
        _need_demo(conn, c.id)
        for table, when in (("alerts", "day = :d"), ("attendance", "day = :d"), ("location_pings", "ts between :lo and :hi"),
                            ("visits", "visit_ts between :lo and :hi")):
            conn.execute(text(f"delete from {table} where company_id = :c and salesman_id = :s and source_tag = :t and {when}"), p)
    return {"ok": True}
