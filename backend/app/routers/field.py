"""Lane C: field force endpoints. Registered in app.main; add routes here, logic in app/field/.

C1: markets, fences, routes with ordered shops, shop contacts, SR mobile numbers and logins, daily SR -> market.
C2: the SR's day and check-in; attendance report.
"""
from datetime import date, datetime, time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.clock import now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field.attendance import attendance_of, check_in_sr, ended_at, start_places, today_market
from app.field.day_end_api import router as day_end_router
from app.field.demo_walk import router as demo_router
from app.field.directions import router as directions_router
from app.field.history_api import router as history_router
from app.field.geofence import parse_fence_geojson
from app.field.breach_api import router as breach_router
from app.field.orders_api import router as orders_router
from app.field.sr_day import sr_with_plan
from app.field.store import refresh_auto_fence
from app.field.tracking_api import router as tracking_router
from app.field.visit_alerts_api import router as visit_alerts_router
from app.report_frame import Column, Report, ReportQuery, fetch, report_query, respond
from app.road_lines import roads_through
from app.security import CompanyCtx, clear_auth_cache, company, company_for, create_user, normalize_phone, writable_company
from app.trade import territory
from app.trade.emergencies_api import sr_router as emergencies_router
from app.trade.holidays import Calendar

router = APIRouter(prefix="/field", tags=["field"])
router.include_router(tracking_router)  # C4: ping, live list, one SR's day
router.include_router(demo_router)  # the SR's route map and the demo mode
router.include_router(directions_router)  # the road way to the market or a shop
router.include_router(breach_router)  # C5: breach report
router.include_router(emergencies_router)  # the salesman cannot go on
router.include_router(orders_router)  # C3: SR orders, visits, returns
router.include_router(history_router)  # past days, and an order for a shop without a visit
router.include_router(day_end_router)  # the salesman finishes the day
router.include_router(visit_alerts_router)  # C6: visit time settings, report


class CheckInIn(BaseModel):
    """The phone sends where it is; who and when come from the token and the server clock (a mandatory location)."""
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


@router.get("/sr/today")
def sr_today(c: CompanyCtx = Depends(sr_with_plan), at: datetime = Depends(now)):
    sid, day = c.principal.salesman_id, today(at)
    with get_engine().connect() as conn:
        m, a = today_market(conn, c.id, sid, day), attendance_of(conn, c.id, sid, day)
        ended = ended_at(conn, c.id, sid, day) if a else None
        me = conn.execute(text("select name, dealer_id from salesmen where id = :s and company_id = :c"), {"s": sid, "c": c.id}).first()
        name, holiday = me and me.name, me and Calendar(conn, c.id, me.dealer_id).dealer(day)
    return {"day": day, "name": name, "holiday": holiday, "market": m["name"] if m else None,
            "start": next((p["name"] for p in start_places(m)), None) if m else None, "attendance": a, "ended_at": ended}


@router.post("/sr/check-in")
def sr_check_in(body: CheckInIn, c: CompanyCtx = Depends(sr_with_plan), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        return check_in_sr(conn, c.id, c.principal.salesman_id, body.lon, body.lat, at, today(at),
                           "simulated" if c.is_demo else "real")


# RPT-13 on-time arrival and RPT-14 attendance: one row per assigned SR-day, so absent = assigned - present.
ATTENDANCE_SQL = """
    select a.day, a.salesman_id sr_id, m.name sr, m.phone sr_phone, a.market_id, k.name market,
           (select mode() within group (order by d.name) from routes r
              join route_shops rs on rs.route_id = r.id join shops s on s.id = rs.shop_id
              join admin_units u on u.id = s.union_or_ward_id join admin_units d on d.id = u.district_id
              where r.market_id = a.market_id and r.company_id = a.company_id) region,
           1 assigned, (t.salesman_id is not null)::int present, coalesce(t.status = 'on_time', false)::int on_time,
           coalesce(t.status = 'late', false)::int late, coalesce(t.source_tag, a.source_tag) source_tag
    from sr_assignments a
    join salesmen m on m.id = a.salesman_id and m.company_id = a.company_id
    join markets k on k.id = a.market_id and k.company_id = a.company_id
    left join attendance t on t.salesman_id = a.salesman_id and t.day = a.day
    where a.company_id = :cid and a.day between :date_from and :date_to"""
ATTENDANCE = Report("attendance", measures=[Column("assigned", "Assigned days", "number"), Column("present", "Present", "number"),
                                            Column("on_time", "On time", "number"), Column("late", "Late", "number")])


@router.get("/reports/attendance")
def attendance_report(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(company_for("company_user"))):
    with get_engine().connect() as conn:
        return respond(ATTENDANCE, fetch(conn, ATTENDANCE_SQL, c.id, q), q)


# ---------- C1: markets, routes, SR phones, assignments ----------
TAG = "real"  # entered by the company itself


class _In(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


def _phone(v: str | None) -> str | None:
    return normalize_phone(v) if v else None


Phone = Annotated[str | None, AfterValidator(_phone)]  # a bad number is a 422 with the F2 message


class MarketIn(_In):
    name: str = Field(min_length=1, max_length=200)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    dealer_id: int | None = Field(None, gt=0)
    start_radius_m: int | None = Field(None, gt=0, le=5000)
    work_start: time | None = None
    work_end: time | None = None

    @model_validator(mode="after")
    def _hours(self):
        if self.work_start and self.work_end and self.work_start >= self.work_end:
            raise ValueError("work_end must be after work_start")
        return self


class RouteIn(_In):
    name: str = Field(min_length=1, max_length=200)


class RouteShopsIn(BaseModel):
    shop_ids: list[int] = Field(max_length=2000)


class ContactIn(_In):
    owner_name: str | None = Field(None, max_length=200)
    phone: Phone = None


class SalesmanIn(_In):
    ext_id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    phone: Phone = None
    dealer_id: int | None = None  # the dealer who plans this salesman's days


class SalesmanUpdate(_In):
    name: str | None = Field(None, min_length=1, max_length=200)
    phone: Phone = None
    dealer_id: int | None = None


class LoginIn(BaseModel):
    password: str


class AssignIn(BaseModel):
    salesman_id: int
    day: date
    market_id: int


def _need(conn, sql: str, what: str, status: int = 404, **p):
    """The id of one of this company's rows, or an error the user can act on."""
    row = conn.execute(text(sql), p).first()
    if row is None:
        raise HTTPException(status, f"{what} not found in your company.")
    return row


def _market_sql(extra: str = "") -> str:
    return f"""select id, name, dealer_id, st_y(start_point) lat, st_x(start_point) lon,
        coalesce(start_radius_m, cast(:radius as int)) start_radius_m, work_start, work_end, fence_source, source_tag,
        st_asgeojson(fence)::json fence {extra} from markets m where company_id = :c"""


@router.get("/markets")
def list_markets(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        rows = conn.execute(text(_market_sql("""
            , (select count(*) from routes r where r.market_id = m.id) routes,
              (select count(*) from route_shops rs join routes r on r.id = rs.route_id where r.market_id = m.id) shops""")
                                 + " order by name"), {"c": c.id, "radius": _radius()}).mappings().all()
    return [dict(r) for r in rows]


def _radius() -> int:
    return int(get_erp_config()["start_radius_m"].value)


def _check_market(conn, c: CompanyCtx, body: MarketIn, market_id: int = 0):
    if conn.execute(text("select 1 from markets where company_id = :c and lower(name) = lower(:n) and id != :i"),
                    {"c": c.id, "n": body.name, "i": market_id}).first():
        raise HTTPException(409, f"A market called '{body.name}' already exists; markets need distinct names.")
    if body.dealer_id is not None:
        _need(conn, "select 1 from dealers where id = :d and company_id = :c and active", "Active dealer", 422, d=body.dealer_id, c=c.id)


_SET = """name = :name, start_radius_m = :start_radius_m, work_start = :work_start,
          work_end = :work_end, start_point = st_setsrid(st_point(:lon, :lat), 4326)"""


@router.post("/markets", status_code=201)
def create_market(body: MarketIn, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        _check_market(conn, c, body)
        mid = conn.execute(text("""insert into markets (company_id, source_tag, name, dealer_id, start_radius_m, work_start,
                work_end, start_point) values (:c, :t, :name, null, :start_radius_m, :work_start, :work_end,
                st_setsrid(st_point(:lon, :lat), 4326)) returning id"""), {**body.model_dump(), "c": c.id, "t": TAG}).scalar()
        # no dealer named: the one whose published area holds the market
        dealer = body.dealer_id or next((m["inside"] for m in territory._markets(conn, c.id) if m["id"] == mid), None)
        if dealer:
            territory.record(conn, c.id, [mid], dealer, today(at), at, c.principal.user_id, "manual", None, TAG)
    return {"id": mid}


@router.put("/markets/{market_id}")
def update_market(market_id: int, body: MarketIn, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        old = _need(conn, "select dealer_id from markets where id = :i and company_id = :c for update", "Market", i=market_id, c=c.id)
        _check_market(conn, c, body, market_id)
        conn.execute(text(f"update markets set {_SET} where id = :id and company_id = :c"),
                     {**body.model_dump(), "id": market_id, "c": c.id})
        if body.dealer_id != old.dealer_id:
            territory.record(conn, c.id, [market_id], body.dealer_id, today(at), at, c.principal.user_id, "manual", None, TAG)
    return {"id": market_id}


@router.get("/markets/{market_id}")
def market_detail(market_id: int, c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        m = conn.execute(text(_market_sql() + " and id = :i"), {"c": c.id, "i": market_id, "radius": _radius()}).mappings().first()
        if m is None:
            raise HTTPException(404, "Market not found in your company.")
        rows = conn.execute(text("""select r.id route_id, r.name route, rs.seq, s.id shop_id, s.ext_id, s.name, s.owner_name,
                s.phone, st_x(s.geom) lon, st_y(s.geom) lat from routes r
                left join route_shops rs on rs.route_id = r.id left join shops s on s.id = rs.shop_id
                where r.market_id = :i and r.company_id = :c order by r.id, rs.seq"""), {"i": market_id, "c": c.id}).mappings()
        routes: dict[int, dict] = {}
        for r in rows:
            route = routes.setdefault(r["route_id"], {"id": r["route_id"], "name": r["route"], "shops": []})
            if r["shop_id"] is not None:
                route["shops"].append({k: r[k] for k in ("seq", "shop_id", "ext_id", "name", "owner_name", "phone", "lon", "lat")})
    lines = roads_through([[(s["lon"], s["lat"]) for s in r["shops"] if s["lon"] is not None] for r in routes.values()])
    return {**m, "routes": [r | {"path": line} for r, line in zip(routes.values(), lines)]}


@router.put("/markets/{market_id}/fence")
def upload_fence(market_id: int, geojson: dict, c: CompanyCtx = Depends(writable_company)):
    try:
        poly = parse_fence_geojson(geojson)
    except ValueError as e:
        raise HTTPException(422, str(e))
    with get_engine().begin() as conn:
        _need(conn, "select 1 from markets where id = :i and company_id = :c", "Market", i=market_id, c=c.id)
        conn.execute(text("""update markets set fence = st_geomfromtext(:w, 4326), fence_source = 'upload'
                             where id = :i and company_id = :c"""), {"w": poly.wkt, "i": market_id, "c": c.id})
    return {"fence_source": "upload"}


@router.delete("/markets/{market_id}/fence")
def reset_fence(market_id: int, c: CompanyCtx = Depends(writable_company)):
    """Drop an uploaded fence and go back to the automatic one."""
    with get_engine().begin() as conn:
        _need(conn, "select 1 from markets where id = :i and company_id = :c", "Market", i=market_id, c=c.id)
        conn.execute(text("update markets set fence_source = null where id = :i and company_id = :c"), {"i": market_id, "c": c.id})
        refresh_auto_fence(conn, c.id, market_id)
        if conn.execute(text("select fence_source from markets where id = :i"), {"i": market_id}).scalar() is None:
            raise HTTPException(422, "This market has no route shops with a location yet, so there is nothing to build a fence from.")
    return {"fence_source": "auto"}


@router.post("/markets/{market_id}/routes", status_code=201)
def create_route(market_id: int, body: RouteIn, c: CompanyCtx = Depends(writable_company)):
    with get_engine().begin() as conn:
        _need(conn, "select 1 from markets where id = :i and company_id = :c", "Market", i=market_id, c=c.id)
        if conn.execute(text("select 1 from routes where market_id = :m and company_id = :c and lower(name) = lower(:n)"),
                        {"m": market_id, "c": c.id, "n": body.name}).first():
            raise HTTPException(409, f"This market already has a route called '{body.name}'.")
        rid = conn.execute(text("""insert into routes (company_id, market_id, name, source_tag) values (:c, :m, :n, :t)
                                   returning id"""), {"c": c.id, "m": market_id, "n": body.name, "t": TAG}).scalar()
    return {"id": rid}


@router.put("/routes/{route_id}/shops")
def set_route_shops(route_id: int, body: RouteShopsIn, c: CompanyCtx = Depends(writable_company)):
    """Replace the ordered shop list of a route; the order sent is the visit order."""
    if len(set(body.shop_ids)) != len(body.shop_ids):
        raise HTTPException(422, "A shop can appear only once on a route.")
    with get_engine().begin() as conn:
        market_id = _need(conn, "select market_id from routes where id = :i and company_id = :c", "Route", i=route_id, c=c.id)[0]
        found = set(conn.execute(text("select id from shops where company_id = :c and id = any(:ids) and removed_at is null"),
                                 {"c": c.id, "ids": body.shop_ids}).scalars())
        if missing := [i for i in body.shop_ids if i not in found]:
            raise HTTPException(422, f"Shops not found in your company: {missing[:5]}.")
        conn.execute(text("delete from route_shops where route_id = :r and company_id = :c"), {"r": route_id, "c": c.id})
        if body.shop_ids:
            conn.execute(text("""insert into route_shops (company_id, route_id, shop_id, seq, source_tag)
                                 values (:c, :r, :s, :q, :t)"""),
                         [{"c": c.id, "r": route_id, "s": s, "q": q, "t": TAG} for q, s in enumerate(body.shop_ids, 1)])
        refresh_auto_fence(conn, c.id, market_id)
    return {"count": len(body.shop_ids)}


@router.get("/shops")
def search_shops(q: str = Query("", max_length=100), c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select id, ext_id, name, owner_name, phone, st_x(geom) lon, st_y(geom) lat from shops
                where company_id = :c and removed_at is null and (strpos(lower(coalesce(name, '')), lower(:q)) > 0 or strpos(lower(ext_id), lower(:q)) > 0)
                order by ext_id limit 20"""), {"c": c.id, "q": q.strip()}).mappings().all()
    return [dict(r) for r in rows]


@router.put("/shops/{shop_id}/contact")
def set_shop_contact(shop_id: int, body: ContactIn, c: CompanyCtx = Depends(writable_company)):
    """Owner name and mobile of a shop: a contact only, never tracked (NFR-04)."""
    with get_engine().begin() as conn:
        _need(conn, "select 1 from shops where id = :i and company_id = :c", "Shop", i=shop_id, c=c.id)
        conn.execute(text("update shops set owner_name = :o, phone = :p where id = :i and company_id = :c"),
                     {"o": body.owner_name or None, "p": body.phone, "i": shop_id, "c": c.id})
    return {"owner_name": body.owner_name or None, "phone": body.phone}


@router.get("/salesmen")
def list_salesmen(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select s.id, s.ext_id, s.name, s.phone, s.dealer_id, s.source_tag,
                exists (select 1 from users u where u.salesman_id = s.id) has_login
                from salesmen s where s.company_id = :c and s.removed_at is null order by s.ext_id"""), {"c": c.id}).mappings().all()
    return [dict(r) for r in rows]


_DUP = "A salesman with that ID or mobile number already exists in your company."


def _need_dealer(conn, cid, dealer_id: int | None) -> None:
    if dealer_id is not None:
        _need(conn, "select 1 from dealers where id = :i and company_id = :c", "Dealer", 422, i=dealer_id, c=cid)


@router.post("/salesmen", status_code=201)
def create_salesman(body: SalesmanIn, c: CompanyCtx = Depends(writable_company)):
    try:
        with get_engine().begin() as conn:
            _need_dealer(conn, c.id, body.dealer_id)
            sid = conn.execute(text("""insert into salesmen (company_id, ext_id, name, phone, dealer_id, attrs, source_tag)
                                       values (:c, :e, :n, :p, :d, '{}', :t) returning id"""),
                               {"c": c.id, "d": body.dealer_id, "e": body.ext_id, "n": body.name, "p": body.phone, "t": TAG}).scalar()
    except IntegrityError:
        raise HTTPException(409, _DUP)
    return {"id": sid, "phone": body.phone}


@router.put("/salesmen/{salesman_id}")
def update_salesman(salesman_id: int, body: SalesmanUpdate, c: CompanyCtx = Depends(writable_company)):
    sent = body.model_fields_set
    try:
        with get_engine().begin() as conn:
            _need(conn, "select 1 from salesmen where id = :i and company_id = :c", "Salesman", i=salesman_id, c=c.id)
            if "name" in sent and body.name:
                conn.execute(text("update salesmen set name = :n where id = :i"), {"n": body.name, "i": salesman_id})
            if "dealer_id" in sent:
                _need_dealer(conn, c.id, body.dealer_id)
                conn.execute(text("update salesmen set dealer_id = :d where id = :i"), {"d": body.dealer_id, "i": salesman_id})
            if "phone" in sent:
                conn.execute(text("update salesmen set phone = :p where id = :i"), {"p": body.phone, "i": salesman_id})
                # the SR's login number follows the contact number
                conn.execute(text("update users set phone = :p where salesman_id = :i and cast(:p as text) is not null"),
                             {"p": body.phone, "i": salesman_id})
    except IntegrityError:
        raise HTTPException(409, _DUP)
    clear_auth_cache()
    return {"id": salesman_id}


@router.post("/salesmen/{salesman_id}/login", status_code=201)
def create_sr_login(salesman_id: int, body: LoginIn, c: CompanyCtx = Depends(writable_company)):
    """Sign-in for an SR: their mobile number and a password you set (F2 creates the user)."""
    try:
        with get_engine().begin() as conn:
            phone = _need(conn, "select phone from salesmen where id = :i and company_id = :c", "Salesman", i=salesman_id, c=c.id)[0]
            if not phone:
                raise HTTPException(422, "Add the salesman's mobile number first; they sign in with it.")
            uid = create_user(conn, None, body.password, "sr", c.id, phone=phone, salesman_id=salesman_id)
    except ValueError as e:
        raise HTTPException(422, str(e))
    except IntegrityError:
        raise HTTPException(409, "This salesman already has a login, or the number is used by another user.")
    return {"user_id": str(uid)}


@router.get("/assignments")
def list_assignments(day: date | None = None, current: date = Depends(today), c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select a.salesman_id, s.name salesman, a.market_id, m.name market, a.day
                from sr_assignments a join salesmen s on s.id = a.salesman_id join markets m on m.id = a.market_id
                where a.company_id = :c and a.day = :d order by s.ext_id"""), {"c": c.id, "d": day or current}).mappings().all()
    return [dict(r) for r in rows]


@router.put("/assignments")
def assign(body: AssignIn, c: CompanyCtx = Depends(writable_company)):
    """One market per SR per day: assigning the same SR and day again replaces the earlier market. A salesman with a dealer
    is planned by that dealer only."""
    with get_engine().begin() as conn:
        if _need(conn, "select dealer_id from salesmen where id = :i and company_id = :c", "Salesman", 422, i=body.salesman_id, c=c.id)[0]:
            raise HTTPException(409, "The dealer of this salesman plans the days. Ask the dealer, or take the salesman away from the dealer first.")
        _need(conn, "select 1 from markets where id = :i and company_id = :c", "Market", 422, i=body.market_id, c=c.id)
        conn.execute(text("""insert into sr_assignments (company_id, salesman_id, day, market_id, source_tag)
                             values (:c, :s, :d, :m, :t) on conflict (salesman_id, day)
                             do update set market_id = excluded.market_id, source_tag = excluded.source_tag"""),
                     {"c": c.id, "s": body.salesman_id, "d": body.day, "m": body.market_id, "t": TAG})
    return {"salesman_id": body.salesman_id, "day": body.day, "market_id": body.market_id}
