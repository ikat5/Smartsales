"""GPS tracking endpoints (lane C, ticket C4): the SR's ping, and management's live list and one SR's day.
NFR-04: only salesmen are tracked; a shop's phone is a contact and never read here."""
import json
import logging
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import text

from app.clock import DHAKA, now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field.attendance import attendance_of, end_work, ended_at, on_list, today_market
from app.field import day_route
from app.field.breach_api import sync_breach
from app.field.demo_walk import demo_on
from app.field.tracking import FUTURE_S, MAX_AGE_H, area_cover, drop_reason, late_point_reason, phone_matches, route_adherence
from app.road_lines import roads_through, shop_lines
from app.security import CompanyCtx, company_for
from app.trade import supply

log = logging.getLogger(__name__)
router = APIRouter(tags=["field"])  # included by routers/field.py, which adds the /field prefix


class PingIn(BaseModel):
    """Where the phone is. The time is the server's, never the phone's (AGENTS.md rule 7)."""
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    accuracy: float | None = Field(None, ge=0, le=100_000)  # metres, as the browser reports it
    speed: float | None = Field(None, ge=0, le=150)  # metres a second, and the direction of travel; empty while the phone does not know
    heading: float | None = Field(None, ge=0, le=360)


class PointIn(PingIn):
    """A point the phone app kept, with its time on the server's clock (the app corrects its own by the server's Date header)."""
    ts: AwareDatetime


class PointsIn(BaseModel):
    points: list[PointIn] = Field(max_length=200)


class PhoneIn(BaseModel):
    """Work that is still only on the phone."""
    waiting: int = Field(ge=0, le=100_000)
    refused: int = Field(0, ge=0, le=100_000)


class EndIn(BaseModel):
    ts: AwareDatetime | None = None  # when Stop was tapped; the phone may have been offline. Default: now


def _start(hrs, a, cfg) -> time:
    """Positions count from the start of the office hours, or from the salesman's own Start work when that is earlier."""
    first = (hrs and hrs["work_start"]) or time.fromisoformat(cfg["work_start"].value)
    return min(first, a["checked_in_at"].astimezone(DHAKA).time()) if a else first


def _span(day: date) -> dict:
    return dict(lo=datetime.combine(day, time.min, DHAKA), hi=datetime.combine(day, time.max, DHAKA))


def seen(conn, c: CompanyCtx, at: datetime, waiting: int | None = None, refused: int | None = None) -> None:
    """The phone reached us. Numbers that are not given stay as they were."""
    conn.execute(text("""insert into sr_phones (salesman_id, company_id, seen_at, waiting, refused, source_tag) values (:s, :c, :at, :w, :r, :t)
        on conflict (salesman_id) do update set seen_at = greatest(sr_phones.seen_at, excluded.seen_at),
        waiting = coalesce(excluded.waiting, sr_phones.waiting), refused = coalesce(excluded.refused, sr_phones.refused)"""),
                 dict(s=c.principal.salesman_id, c=c.id, at=at, w=waiting, r=refused, t="simulated" if c.is_demo else "real"))


def looked(conn, c: CompanyCtx, salesman_id: int, day: date, at: datetime) -> None:
    """Write down that this user opened the positions of this salesman; once an hour, as the pages refresh by themselves."""
    conn.execute(text("""insert into location_views (company_id, user_id, salesman_id, day, at, source_tag) select :c, :u, :s, :d, :at, :t
        where not exists (select 1 from location_views v where v.company_id = :c and v.salesman_id = :s and v.user_id = :u and v.day = :d
          and v.at > cast(:at as timestamptz) - interval '1 hour')"""),
                 dict(c=c.id, u=c.principal.user_id, s=salesman_id, d=day, at=at, t="simulated" if c.is_demo else "real"))


HOURS_SQL = """select m.work_start, m.work_end from sr_assignments a join markets m on m.id = a.market_id and m.company_id = a.company_id
               where a.company_id = :cid and a.salesman_id = :sid and a.day = :day"""


@router.post("/sr/ping")
def sr_ping(body: PingIn, c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)):
    """Store the ping during working hours after check-in; otherwise accept and drop it, saying why (200, stored=false)."""
    sid, day, cfg = c.principal.salesman_id, today(at), get_erp_config()
    reply = dict(interval_s=cfg["ping_interval_s"].value)
    with get_engine().begin() as conn:
        hrs = conn.execute(text(HOURS_SQL), dict(cid=c.id, sid=sid, day=day)).mappings().first()
        a = attendance_of(conn, c.id, sid, day)
        why = "work_ended" if ended_at(conn, c.id, sid, day) else drop_reason(at, a is not None, _start(hrs, a, cfg), hrs and hrs["work_end"])
        if why:
            return reply | dict(stored=False, reason=why)
        tag = "simulated" if c.is_demo else "real"
        conn.execute(text("""insert into location_pings (company_id, salesman_id, ts, point, accuracy_m, speed_mps, heading_deg, source_tag)
                             values (:c, :s, :ts, st_setsrid(st_makepoint(:lon, :lat), 4326), :acc, :v, :hd, :tag)"""),
                     dict(c=c.id, s=sid, ts=at, lon=body.lon, lat=body.lat, acc=body.accuracy, v=body.speed, hd=body.heading, tag=tag))
        seen(conn, c, at)
        try:  # C5: an alerting bug must never lose the location point, so it runs in a savepoint
            with conn.begin_nested():
                sync_breach(conn, c.id, sid, day, at, tag)
        except Exception:
            log.exception("geofence breach detection failed for salesman %s; the ping is kept", sid)
    return reply | dict(stored=True, reason=None)


def _store_day(conn, c: CompanyCtx, day: date, points: list[PointIn], at: datetime) -> tuple[int, str | None]:
    """Store one day's points in time order. Returns how many are new, and why a point of this moment would be dropped."""
    sid, cfg = c.principal.salesman_id, get_erp_config()
    hrs = conn.execute(text(HOURS_SQL), dict(cid=c.id, sid=sid, day=day)).mappings().first()
    a, tag = attendance_of(conn, c.id, sid, day), "simulated" if c.is_demo else "real"
    rule = (a and a["checked_in_at"], ended_at(conn, c.id, sid, day) if a else None,
            _start(hrs, a, cfg), hrs and hrs["work_end"])
    keep = sorted((p for p in points if late_point_reason(p.ts, at, *rule) is None), key=lambda p: p.ts)
    if keep:
        # one statement: a batch sent again after a lost reply adds nothing, as its times are already there
        new = conn.execute(text("""
            with x as (select distinct on (ts) * from unnest(cast(:ts as timestamptz[]), cast(:lon as float8[]), cast(:lat as float8[]), cast(:acc as float8[]),
                       cast(:v as float8[]), cast(:hd as float8[])) as x(ts, lon, lat, acc, v, hd)),
            ins as (insert into location_pings (company_id, salesman_id, ts, point, accuracy_m, speed_mps, heading_deg, source_tag)
                select :c, :s, x.ts, st_setsrid(st_makepoint(x.lon, x.lat), 4326), x.acc, x.v, x.hd, :tag from x where not exists
                (select 1 from location_pings p where p.company_id = :c and p.salesman_id = :s and p.ts = x.ts) returning ts, point)
            select ins.ts, coalesce(st_covers(k.fence, ins.point), true) inside from ins
            left join sr_assignments g on g.company_id = :c and g.salesman_id = :s and g.day = :day
            left join markets k on k.id = g.market_id and k.company_id = :c order by ins.ts"""),
                           dict(c=c.id, s=sid, day=day, tag=tag, ts=[p.ts for p in keep], lon=[p.lon for p in keep],
                                lat=[p.lat for p in keep], acc=[p.accuracy for p in keep], v=[p.speed for p in keep], hd=[p.heading for p in keep])).all()
        turns = [ts for i, (ts, inside) in enumerate(new) if i in (0, len(new) - 1) or inside != new[i - 1].inside]
        try:  # as in sr_ping: an alerting bug must never lose the points
            with conn.begin_nested():
                for ts in turns:  # replay each crossing of the fence, so one that happened offline is reported too
                    sync_breach(conn, c.id, sid, day, ts, tag)
        except Exception:
            log.exception("geofence breach detection failed for salesman %s; the points are kept", sid)
    else:
        new = []
    return len(new), late_point_reason(at, at, *rule)


@router.post("/sr/pings")
def sr_pings(body: PointsIn, c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)):
    """The phone app's points, also those it kept while offline. Send an empty list to ask only whether to go on:
    `stop` is true when the work of today is over."""
    days: dict[date, list[PointIn]] = {today(at): []}
    for p in body.points:
        if not at - timedelta(hours=MAX_AGE_H) <= p.ts <= at + timedelta(seconds=FUTURE_S):
            continue  # late_point_reason would drop it; here it also keeps a silly date out of the day maths
        days.setdefault(today(p.ts), []).append(p)
    with get_engine().begin() as conn:
        conn.execute(text("select pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"breach:{c.id}:{c.principal.salesman_id}"})
        done = {d: _store_day(conn, c, d, points, at) for d, points in days.items()}
        seen(conn, c, at)
    why = done[today(at)][1]
    return dict(interval_s=get_erp_config()["ping_interval_s"].value, stored=sum(n for n, _ in done.values()), reason=why,
                stop=why in ("not_checked_in", "after_work_end", "work_ended"))


@router.post("/sr/phone")
def sr_phone(body: PhoneIn, c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)):
    """The page tells how much work still waits on the phone, so the dealer knows that numbers may be incomplete."""
    with get_engine().begin() as conn:
        seen(conn, c, at, body.waiting, body.refused)
    return {"seen_at": at}


@router.post("/sr/end-day")
def sr_end_day(body: EndIn, c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)):
    """Stop work. Points after this are dropped until the SR starts again."""
    ts = min(max(body.ts or at, at - timedelta(hours=MAX_AGE_H)), at)
    with get_engine().begin() as conn:
        return {"ended_at": end_work(conn, c.id, c.principal.salesman_id, ts, at, today(ts), "simulated" if c.is_demo else "real")}


LIVE_SQL = """
    select m.id salesman_id, m.name, m.phone, k.name market, (a.salesman_id is not null) assigned,
           (t.salesman_id is not null) checked_in, p.ts last_ping_at, st_x(p.point) lon, st_y(p.point) lat,
           p.accuracy_m accuracy, p.source_tag,
           exists (select 1 from alerts g where g.company_id = m.company_id and g.salesman_id = m.id and g.day = :day
                   and g.kind = 'geofence_exit' and g.detail->>'returned_at' is null) outside_fence,
           coalesce((select max(g.ts) from alerts g where g.company_id = m.company_id and g.salesman_id = m.id and g.day = :day
                     and g.kind = 'work_ended' and g.detail->>'resumed_at' is null),
                    case when t.salesman_id is not null and :at > (cast(:day as date) + k.work_end) at time zone 'Asia/Dhaka'
                         then (cast(:day as date) + k.work_end) at time zone 'Asia/Dhaka' end) ended_at
    from salesmen m
    left join sr_assignments a on a.salesman_id = m.id and a.day = :day
    left join markets k on k.id = a.market_id and k.company_id = m.company_id
    left join attendance t on t.salesman_id = m.id and t.day = :day
    left join lateral (select ts, point, accuracy_m, source_tag from location_pings
                       where company_id = m.company_id and salesman_id = m.id and ts between :lo and :hi
                       order by ts desc limit 1) p on true
    where m.company_id = :cid and m.removed_at is null order by m.name, m.id"""


@router.get("/live")
def live(q: str | None = None, c: CompanyCtx = Depends(company_for("company_user")), at: datetime = Depends(now)):
    """Today's SRs with their last ping. `q` searches every salesman of the company by mobile number, any format."""
    day = today(at)
    with get_engine().connect() as conn:
        rows = conn.execute(text(LIVE_SQL), dict(cid=c.id, day=day, at=at, **_span(day))).mappings().all()
        demo = demo_on(conn, c.id)
    try:
        keep = [r for r in rows if phone_matches(r["phone"], q)] if q else [r for r in rows if r["assigned"] or r["last_ping_at"]]
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return {"day": day, "demo": demo, "srs": [dict(r) for r in keep]}


PINGS_SQL = """select ts, st_x(point) lon, st_y(point) lat, accuracy_m accuracy, source_tag from location_pings
               where company_id = :cid and salesman_id = :sid and ts between :lo and :hi order by ts, id"""
VISITS_SQL = """select v.shop_id, s.name, v.visit_ts ts, st_x(s.geom) lon, st_y(s.geom) lat from visits v
                join shops s on s.id = v.shop_id where v.company_id = :cid and v.salesman_id = :sid
                and v.visit_ts between :lo and :hi order by v.visit_ts, v.id"""
PLAN_SQL = """select r.id route_id, rs.shop_id, s.name, st_x(s.geom) lon, st_y(s.geom) lat, u.name area
              from routes r join route_shops rs on rs.route_id = r.id and rs.company_id = r.company_id
              join shops s on s.id = rs.shop_id left join admin_units u on u.id = s.union_or_ward_id
              where r.company_id = :cid and """ + on_list("sid", "day", "mid") + " order by r.market_id <> :mid, r.id, rs.seq"


@router.get("/live/{salesman_id}")
def sr_day(salesman_id: int, c: CompanyCtx = Depends(company_for("company_user")), at: datetime = Depends(now)):
    """One SR's day: the path by server receive time, visited shops in order, planned shops visited or missed."""
    day = today(at)
    p = dict(cid=c.id, sid=salesman_id, **_span(day))
    with get_engine().begin() as conn:
        sr = conn.execute(text("select id, name, phone from salesmen where id = :sid and company_id = :cid"), p).mappings().first()
        if sr is None:
            raise HTTPException(404, "No such salesman in your company.")
        looked(conn, c, salesman_id, day, at)
        m = today_market(conn, c.id, salesman_id, day)
        path = [dict(r) for r in conn.execute(text(PINGS_SQL), p).mappings()]
        visits = [dict(r) for r in conn.execute(text(VISITS_SQL), p).mappings()]
        plan = conn.execute(text(PLAN_SQL), dict(cid=c.id, mid=m["id"], sid=salesman_id, day=day)).mappings().all() if m else []
        fence = conn.execute(text("select st_asgeojson(fence, 6) from markets where id = :m"), {"m": m["id"]}).scalar() if m else None
    visit_path = shop_lines([[(v["shop_id"], v["lon"], v["lat"]) for v in visits if v["lon"] is not None]], supply.stored_chain(c.id)[0])[0]
    names = {r["shop_id"]: dict(r) for r in plan}
    routes: dict[int, list[int]] = {}
    for r in plan:
        routes.setdefault(r["route_id"], []).append(r["shop_id"])
    adherence = route_adherence(list(routes.values()), [v["shop_id"] for v in visits]) if m else None
    outside = set(adherence["outside"]) if adherence else set()
    return {"day": day, "sr": dict(sr), "market": m["name"] if m else None, "path": path, "visit_path": visit_path, "fence": fence and json.loads(fence),
            "areas": area_cover([(r["shop_id"], r["area"]) for r in plan], {v["shop_id"] for v in visits}),
            "visits": [v | dict(outside=v["shop_id"] in outside) for v in visits],
            "adherence": adherence and adherence | dict(
                missed=[{k: names[s][k] for k in ("shop_id", "name", "lon", "lat")} for s in adherence["missed"]],
                planned=len(adherence["planned"]), visited=len(adherence["visited"]), outside=len(outside))}


COVER_SQL = """select k.id, k.name, st_asgeojson(k.fence, 6) fence,
        (select string_agg(m.name, ', ' order by m.name) from sr_assignments a join salesmen m on m.id = a.salesman_id
          where a.company_id = k.company_id and a.market_id = k.id and a.day = :day) salesmen,
        count(distinct rs.shop_id) shops,
        count(distinct rs.shop_id) filter (where exists (select 1 from visits v where v.company_id = k.company_id
          and v.shop_id = rs.shop_id and v.visit_ts between :lo and :hi)) visited
    from markets k left join routes r on r.market_id = k.id and r.company_id = k.company_id
    left join route_shops rs on rs.route_id = r.id and rs.company_id = k.company_id
    where k.company_id = :cid group by k.id order by k.name"""
COVER_SHOPS_SQL = """select s.id, coalesce(s.name, s.ext_id) as name, st_x(s.geom) lon, st_y(s.geom) lat,
        (select min(r.market_id) from route_shops rs join routes r on r.id = rs.route_id where rs.company_id = s.company_id and rs.shop_id = s.id) market_id,
        exists (select 1 from visits v where v.company_id = s.company_id and v.shop_id = s.id and v.visit_ts between :lo and :hi) visited
    from shops s where s.company_id = :cid and s.removed_at is null and s.geom is not null"""


@router.get("/coverage")
def coverage(c: CompanyCtx = Depends(company_for("company_user")), day: date = Depends(today)):
    """Every market with its border and today's salesmen, and every shop: on whose route, and visited today."""
    p = dict(cid=c.id, day=day, **_span(day))
    with get_engine().connect() as conn:
        markets = conn.execute(text(COVER_SQL), p).mappings().all()
        shops = conn.execute(text(COVER_SHOPS_SQL), p).mappings().all()
    return {"day": day, "markets": [dict(m) | dict(fence=m["fence"] and json.loads(m["fence"])) for m in markets], "shops": [dict(s) for s in shops]}


DAY_LIST_SQL = """select s.id, s.ext_id, s.name, s.phone, s.source_tag,
    (select coalesce(json_agg(a.day order by a.day), '[]') from sr_assignments a where a.company_id = s.company_id and a.salesman_id = s.id
       and a.day between :lo and :hi) days,
    (select coalesce(json_agg(distinct (v.visit_ts at time zone 'Asia/Dhaka')::date), '[]') from visits v where v.company_id = s.company_id
       and v.salesman_id = s.id and v.visit_ts >= :lo) active
    from salesmen s where s.company_id = :c and s.removed_at is null order by s.name, s.id"""
DAY_MARKET_SQL = """select m.id, m.name, m.dealer_id, st_x(m.start_point) lon, st_y(m.start_point) lat, st_asgeojson(m.fence, 6) fence, m.fence_source
    from sr_assignments a join markets m on m.id = a.market_id and m.company_id = a.company_id
    where a.company_id = :cid and a.salesman_id = :sid and a.day = :day"""
DAY_PLAN_SQL = """select r.id route_id, r.name route, rs.seq, s.id shop_id from routes r
    join route_shops rs on rs.route_id = r.id and rs.company_id = r.company_id join shops s on s.id = rs.shop_id
    where r.company_id = :cid and """ + on_list("sid", "day", "mid") + " order by r.market_id <> :mid, r.id, rs.seq"
DAY_VISITS_SQL = """select v.shop_id, coalesce(s.name, s.ext_id) as name, v.visit_ts ts, v.left_at, v.distance_m, v.source_tag, st_x(s.geom) lon, st_y(s.geom) lat,
    st_x(v.arrive_point) at_lon, st_y(v.arrive_point) at_lat from visits v join shops s on s.id = v.shop_id
    where v.company_id = :cid and v.salesman_id = :sid and v.visit_ts between :lo and :hi order by v.visit_ts, v.id"""


@router.get("/day-routes")
def day_routes(c: CompanyCtx = Depends(company_for("company_user")), day: date = Depends(today)):
    """The salesmen to choose from, the days they were assigned (30 days back, 14 ahead) and the day to show first."""
    with get_engine().connect() as conn:
        rows = conn.execute(text(DAY_LIST_SQL), dict(c=c.id, lo=day - timedelta(days=30), hi=day + timedelta(days=14))).mappings().all()
    out = []
    for r in rows:
        days, active = ([date.fromisoformat(x) for x in r[k]] for k in ("days", "active"))
        out.append({k: r[k] for k in ("id", "ext_id", "name", "phone", "source_tag")}
                   | dict(days=sorted({*days, *active}, reverse=True), default_day=day_route.default_day(days, active, day)))
    return {"today": day, "salesmen": out}


@router.get("/day-routes/{salesman_id}")
def day_route_of(salesman_id: int, day: date, c: CompanyCtx = Depends(company_for("company_user")), at: datetime = Depends(now)):
    """One salesman's day: supplying dealer, assigned shops with their visit status, the planned route and the recorded one."""
    p, cfg = dict(cid=c.id, sid=salesman_id, day=day, **_span(day)), {k: v.value for k, v in get_erp_config().items()}
    with get_engine().begin() as conn:
        def rows(sql, **more):
            return [dict(r) for r in conn.execute(text(sql), p | more).mappings()]
        sr = next(iter(rows("select id, ext_id, name, phone, source_tag from salesmen where id = :sid and company_id = :cid")), None)
        if sr is None:
            raise HTTPException(404, "No such salesman in your company.")
        looked(conn, c, salesman_id, day, at)
        market = next(iter(rows(DAY_MARKET_SQL)), None)
        plan = rows(DAY_PLAN_SQL, mid=market["id"]) if market else []
        visits, pings = rows(DAY_VISITS_SQL), rows(PINGS_SQL)
        net = supply.load(conn, c.id, day)
    shops = {s["id"]: s for s in net["shops"]}
    plan = [x | {k: shops[x["shop_id"]][k] for k in ("name", "address", "area", "upazila", "lon", "lat")} for x in plan if x["shop_id"] in shops]
    dealer = next((d for d in net["dealers"] if market and d["id"] == market["dealer_id"]), None)
    stored = supply.stored_chain(c.id)[0]
    out = day_route.build(plan, visits, pings, dealer, stored, day, today(at), float(cfg["shop_radius_m"]),
                          float(cfg["field_speed_kmh"]), float(cfg["road_detour"]), float(cfg["planned_visit_min"]))
    at_shop = {s["shop_id"]: (s["lon"], s["lat"]) for s in out["shops"]}
    out["actual"]["visit_path"] = shop_lines([[(i, *at_shop[i]) for i in out["actual"]["order"] if i in at_shop]], stored)[0]
    if any(x["path"] is None for x in out["planned"]["legs"]):
        start = [(dealer["lon"], dealer["lat"])] if dealer and dealer["lon"] is not None else []
        out["planned"]["path"] = roads_through([start + [at_shop[i] for i in out["planned"]["order"]]])[0]
    if dealer:
        live = out["live"]
        dealer = {k: v for k, v in dealer.items() if k != "factory_leg"} | dict(
            assigned_shops=out["assigned"], from_salesman_km=live and dealer["lon"] is not None and day_route._km(dealer["lon"], dealer["lat"], (live["lon"], live["lat"])) or None)
    fence = market and market["fence"] and json.loads(market["fence"])
    return dict(day=day, today=today(at), salesman=sr, dealer=dealer, radius_m=cfg["shop_radius_m"],
                market=market and dict(id=market["id"], name=market["name"], lon=market["lon"], lat=market["lat"], fence=fence, fence_source=market["fence_source"]), **out)
