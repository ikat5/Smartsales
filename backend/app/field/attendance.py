"""SR check-in at the market's starting point (C2): today's market, one attendance row per SR per day, the alert."""
from datetime import date, datetime, time, timedelta

from fastapi import HTTPException
from sqlalchemy import text

from app.alerts import write_alert
from app.erp_config import get_erp_config
from app.field.checkin import BD, check_in, distance_m

# shortcut: the radius and work start come from config/erp.yaml unless the market sets its own; a per-company
# override in companies.profile can be added here when a company needs one.
TODAY_MARKET = """select m.id, m.name, m.dealer_id, st_x(m.start_point) lon, st_y(m.start_point) lat, m.start_radius_m, m.work_start, m.work_end,
                  d.name office, st_x(d.point) office_lon, st_y(d.point) office_lat
                  from sr_assignments a join markets m on m.id = a.market_id and m.company_id = a.company_id
                  left join dealers d on d.id = m.dealer_id and d.company_id = m.company_id
                  where a.company_id = :cid and a.salesman_id = :sid and a.day = :day"""
ATTENDANCE = """select status, checked_in_at, distance_m from attendance
                where company_id = :cid and salesman_id = :sid and day = :day"""


def today_market(conn, company_id, salesman_id: int, day: date):
    return conn.execute(text(TODAY_MARKET), dict(cid=company_id, sid=salesman_id, day=day)).mappings().first()


def start_places(m) -> list[dict]:
    """Where today's work may start: the dealer's office, where the salesman comes in the morning, or the start point of the market."""
    return [p for p in ({"name": m["office"], "lon": m["office_lon"], "lat": m["office_lat"]}, {"name": m["name"], "lon": m["lon"], "lat": m["lat"]}) if p["lon"] is not None]


def on_list(sid: str, day: str, market: str) -> str:
    """SQL condition on `rs` (route_shops) and `r` (routes), with the names of three parameters: the shop is on the salesman's
    list of that day. Without a list (the company assigned the market itself) every shop of the market counts."""
    rows = f"select 1 from sr_day_shops z where z.salesman_id = :{sid} and z.day = :{day}"
    return f"(case when exists ({rows}) then exists ({rows} and z.shop_id = rs.shop_id and z.route_id = rs.route_id) else r.market_id = :{market} end)"


def attendance_of(conn, company_id, salesman_id: int, day: date):
    return conn.execute(text(ATTENDANCE), dict(cid=company_id, sid=salesman_id, day=day)).mappings().first()


def need_start(conn, company_id, salesman_id: int, day: date, going_on: bool = False) -> None:
    """409 before Start work. `going_on`: the work must also not have ended."""
    if attendance_of(conn, company_id, salesman_id, day) is None:
        raise HTTPException(409, "Start work first. You can visit shops after you tap Start work.")
    if going_on and ended_at(conn, company_id, salesman_id, day):
        raise HTTPException(409, "You ended your work today. Tap Start work again before you visit a shop.")


def ended_at(conn, company_id, salesman_id: int, day: date) -> datetime | None:
    """When the SR stopped work that day, or None while they work. Kept as a `work_ended` alert, so management sees it."""
    return conn.execute(text("""select max(ts) from alerts where company_id = :cid and salesman_id = :sid and day = :day
                                and kind = 'work_ended' and detail->>'resumed_at' is null"""),
                        dict(cid=company_id, sid=salesman_id, day=day)).scalar()


def end_work(conn, company_id, salesman_id: int, ts: datetime, at: datetime, day: date, tag: str) -> datetime:
    """Stop work at `ts`, kept between the check-in and now. A second stop returns the first one."""
    done = attendance_of(conn, company_id, salesman_id, day)
    if done is None:
        raise HTTPException(409, "You have not started work on this day, so there is nothing to stop.")
    conn.execute(text("select 1 from salesmen where id = :s for update"), {"s": salesman_id})  # two stops at once write one alert
    if old := ended_at(conn, company_id, salesman_id, day):
        return old
    ts = min(max(ts, done["checked_in_at"]), at)
    market = today_market(conn, company_id, salesman_id, day)
    write_alert(conn, company_id, "work_ended", ts=ts, source_tag=tag, salesman_id=salesman_id, market_id=market and market["id"])
    return ts


def minutes_late(at: datetime, work_start: time) -> int:
    bd = at.astimezone(BD)
    return int((bd - datetime.combine(bd.date(), work_start, tzinfo=BD)).total_seconds() // 60)


def check_in_sr(conn, company_id, salesman_id: int, lon: float, lat: float, at: datetime, day: date, tag: str) -> dict:
    """Idempotent: a second check-in on the same day returns the first one. After a stop it starts the work again."""
    market = today_market(conn, company_id, salesman_id, day)
    if market is None:
        raise HTTPException(409, "No market is assigned to you today. Ask your dealer or manager to assign one.")
    places = start_places(market)
    if not places:
        raise HTTPException(409, f"{market['name']} has no starting point yet. Ask your dealer to set the office on the map.")
    cfg = get_erp_config()
    place = min(places, key=lambda p: distance_m((lon, lat), (p["lon"], p["lat"])))
    radius = (place["name"] == market["name"] and market["start_radius_m"]) or cfg["start_radius_m"].value
    work_start = market["work_start"] or time.fromisoformat(cfg["work_start"].value)
    done = attendance_of(conn, company_id, salesman_id, day)
    reply = dict(market=market["name"], radius_m=radius, work_start=work_start.strftime("%H:%M"))
    if done:
        conn.execute(text("""update alerts set detail = detail || jsonb_build_object('resumed_at', cast(:at as text)) where company_id = :cid
                             and salesman_id = :sid and day = :day and kind = 'work_ended' and detail->>'resumed_at' is null"""),
                     dict(at=at.isoformat(), cid=company_id, sid=salesman_id, day=day))
        return reply | dict(result="already", status=done["status"], checked_in_at=done["checked_in_at"],
                            distance_m=done["distance_m"])
    r = check_in((lon, lat), (place["lon"], place["lat"]), radius, work_start, at)
    if not r.inside:
        return reply | dict(market=place["name"], result="too_far", status=None, checked_in_at=None, distance_m=r.distance_m)
    inserted = conn.execute(text("""insert into attendance (salesman_id, day, company_id, checked_in_at, status, point,
                                    distance_m, source_tag) values (:sid, :day, :cid, :at, :status,
                                    st_setsrid(st_makepoint(:lon, :lat), 4326), :d, :tag)
                                    on conflict do nothing"""),
                            dict(sid=salesman_id, day=day, cid=company_id, at=at, status=r.status, lon=lon, lat=lat,
                                 d=r.distance_m, tag=tag)).rowcount
    if inserted:  # once a day for each salesman; simulated days of the demo stay
        conn.execute(text("delete from location_pings where company_id = :c and salesman_id = :s and ts < :old and source_tag <> 'simulated'"),
                     dict(c=company_id, s=salesman_id, old=at - timedelta(days=int(cfg["ping_keep_days"].value))))
    if inserted:  # a parallel request that lost the race writes no second alert
        late = r.status == "late"
        write_alert(conn, company_id, "late_arrival" if late else "on_time_arrival", ts=at, source_tag=tag,
                    salesman_id=salesman_id, market_id=market["id"],
                    detail={"minutes_late": minutes_late(at, work_start)} if late else None)
    done = attendance_of(conn, company_id, salesman_id, day)
    return reply | dict(result="already" if not inserted else r.status, status=done["status"],
                        checked_in_at=done["checked_in_at"], distance_m=done["distance_m"])
