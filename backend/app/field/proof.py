"""What the phone sends as proof of a visit, kept next to the visit; and the server's verdict. The rules are in verdict.py."""
from datetime import datetime, timedelta

from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import text

from app.erp_config import get_erp_config
from app.field.checkin import distance_m
from app.field.verdict import Fix, Limits, judge, speed_kmh


class Proof(BaseModel):
    """One end of a visit. Everything may be missing: an older phone app does not send it, and that is a question, not an error."""
    lon: float | None = Field(None, ge=-180, le=180)
    lat: float | None = Field(None, ge=-90, le=90)
    accuracy: float | None = Field(None, ge=0, le=100_000)
    phone_at: AwareDatetime | None = None
    mocked: bool = False


def limits(numbers: dict | None = None) -> Limits:
    cfg, own = get_erp_config(), numbers or {}
    return Limits(float(own.get("visit_radius_m", cfg["shop_radius_m"].value)), float(own.get("visit_accuracy_m", cfg["visit_accuracy_m"].value)),
                  float(cfg["visit_clock_min"].value), float(cfg["visit_max_kmh"].value))


def start_proof(conn, cid, salesman_id: int, visit_id: int, spot: tuple[float, float], at: datetime, p: Proof) -> None:
    # the last known position before the visit: a jump nobody can travel means that the position is false
    last = conn.execute(text("""select ts, st_x(point) lon, st_y(point) lat from location_pings where company_id = :c and salesman_id = :s and ts < :at and ts > :since
        order by ts desc limit 1"""), {"c": cid, "s": salesman_id, "at": at, "since": at - timedelta(hours=12)}).first()
    speed = speed_kmh((last.lon, last.lat), last.ts, spot, at) if last else None
    conn.execute(text("update visits set start_accuracy_m = :a, phone_start_at = :p, mocked = :m, speed_kmh = :v where id = :i"),
                 {"a": p.accuracy, "p": p.phone_at, "m": p.mocked, "v": speed, "i": visit_id})


def end_proof(conn, cid, visit_id: int, at: datetime, p: Proof) -> str | None:
    """Keep the end position and write the verdict. Returns it."""
    v = conn.execute(text("""select v.visit_ts, v.distance_m, v.start_accuracy_m, v.phone_start_at, coalesce(v.mocked, false) mocked, v.speed_kmh, v.arrive_point is not null has_start,
            st_x(s.geom) lon, st_y(s.geom) lat, x.numbers from visits v join shops s on s.id = v.shop_id join salesmen m on m.id = v.salesman_id
            left join dealer_route_settings x on x.dealer_id = m.dealer_id where v.id = :i and v.company_id = :c"""), {"i": visit_id, "c": cid}).mappings().one()
    here = p.lon is not None and p.lat is not None
    away = distance_m((p.lon, p.lat), (v["lon"], v["lat"])) if here and v["lon"] is not None else None
    start = Fix(v["distance_m"], v["start_accuracy_m"], v["visit_ts"], v["phone_start_at"], v["mocked"], v["speed_kmh"], True) if v["has_start"] else None
    verdict, why = judge(start, Fix(away, p.accuracy if here else None, at, p.phone_at, p.mocked, known=here), False, limits(v["numbers"]))
    conn.execute(text("""update visits set end_point = case when :here then st_setsrid(st_makepoint(cast(:x as float), cast(:y as float)), 4326) end, end_accuracy_m = :a, end_distance_m = :d,
        phone_end_at = :p, mocked = coalesce(mocked, false) or :m, verdict = :v, verdict_why = :w where id = :i"""),
                 {"here": here, "x": p.lon, "y": p.lat, "a": p.accuracy, "d": away, "p": p.phone_at, "m": p.mocked, "v": verdict, "w": why, "i": visit_id})
    return verdict
