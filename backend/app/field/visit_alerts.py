"""Visit time alerts and the visit time report (C6). The rules are in visit_time.py; this reads and writes the database."""
import json

from sqlalchemy import text

from app.alerts import write_alert
from app.erp_config import get_erp_config
from app.field.visit_time import classify_visit, visit_minutes, visit_settings
from app.report_frame import SHOP_REGION

KIND = {"short": "visit_short", "long": "visit_long"}


def company_visit_settings(conn, cid) -> tuple[float, float]:
    """(planned, tolerance) minutes: the company's own setting over the config default."""
    cfg = get_erp_config()
    profile = conn.execute(text("select profile from companies where id = :c"), {"c": cid}).scalar()
    return visit_settings(profile, (cfg["planned_visit_min"].value, cfg["visit_tolerance_min"].value))


def save_visit_settings(conn, cid, planned: float, tolerance: float) -> None:
    visit_settings({"planned_visit_min": planned, "visit_tolerance_min": tolerance}, (planned, tolerance))  # raises ValueError if wrong
    conn.execute(text("update companies set profile = profile || cast(:p as jsonb) where id = :c"),
                 {"c": cid, "p": json.dumps({"planned_visit_min": planned, "visit_tolerance_min": tolerance})})


def alert_on_end(conn, cid, sid, visit_id: int, market_id, tag: str) -> int | None:
    """Write a visit_short / visit_long alert for an ended visit, once. A visit without left_at (an upload) never alerts."""
    v = conn.execute(text("""select v.visit_ts, v.left_at, s.name shop from visits v join shops s on s.id = v.shop_id
                             where v.id = :v and v.company_id = :c"""), dict(v=visit_id, c=cid)).mappings().first()
    if v is None or v["left_at"] is None:
        return None
    planned, tolerance = company_visit_settings(conn, cid)
    minutes = visit_minutes(v["visit_ts"], v["left_at"])
    kind = classify_visit(minutes, planned, tolerance)
    if kind is None or conn.execute(text("""select 1 from alerts where company_id = :c and kind in ('visit_short', 'visit_long')
                                            and detail->>'visit_id' = cast(:v as text)"""), dict(c=cid, v=visit_id)).scalar():
        return None
    return write_alert(conn, cid, KIND[kind], ts=v["left_at"], source_tag=tag, salesman_id=sid, market_id=market_id,
                       detail={"shop": v["shop"], "minutes": round(minutes, 1), "planned_min": planned, "visit_id": visit_id})


# One row per ended visit (uploads have no left_at), its order value, and the SR's market that day.
REPORT_SQL = f"""
    select t.*, t.order_value value_per_visit from (select (v.left_at at time zone 'Asia/Dhaka')::date as day, v.salesman_id sr_id, m.name sr, m.phone sr_phone, a.market_id, k.name market,
           {SHOP_REGION} region, 1 visits, round((extract(epoch from v.left_at - v.visit_ts) / 60)::numeric, 1)::float minutes,
           coalesce((select sum(l.qty * l.unit_price) from order_lines l where l.order_id = v.order_id), 0)::float order_value,
           v.source_tag
    from visits v
    join salesmen m on m.id = v.salesman_id and m.company_id = v.company_id
    join shops s on s.id = v.shop_id
    left join sr_assignments a on a.salesman_id = v.salesman_id and a.company_id = v.company_id
                              and a.day = (v.left_at at time zone 'Asia/Dhaka')::date
    left join markets k on k.id = a.market_id and k.company_id = v.company_id
    where v.company_id = :cid and v.left_at is not null
      and (v.left_at at time zone 'Asia/Dhaka')::date between :date_from and :date_to) t"""
