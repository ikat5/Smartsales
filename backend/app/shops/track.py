"""Follow a delivery: who brings the order today, how many shops come before, and where the salesman is when this shop is next.

A shop sees a salesman's position only while the goods are on the way to it: work has started and not ended, every earlier stop is done, the
position is fresh and the shop is not served yet. Each look is written down, as for the dealer."""
from datetime import date, datetime

from sqlalchemy import text

from app.erp_config import get_erp_config
from app.field.directions import road_way
from app.field.tracking_api import looked
from app.security import CompanyCtx
from app.trade.live_api import SHOPS_SQL, day_params

MEN_SQL = """select m.id, coalesce(m.name, m.ext_id) as name, m.phone, a.market_id, t.checked_in_at is not null started,
      exists (select 1 from alerts g where g.company_id = :c and g.salesman_id = m.id and g.day = :day and g.kind = 'work_ended' and g.detail->>'resumed_at' is null) ended,
      p.ts, st_x(p.point) lon, st_y(p.point) lat, p.source_tag
    from sr_assignments a join salesmen m on m.id = a.salesman_id and m.company_id = a.company_id left join attendance t on t.salesman_id = m.id and t.day = a.day
    left join lateral (select ts, point, source_tag from location_pings where company_id = :c and salesman_id = m.id and ts between :lo and :hi order by ts desc limit 1) p on true
    where a.company_id = :c and a.day = :day and m.dealer_id = :d order by m.id"""


def place_in_line(stops: list[dict], shop_id: int) -> int | None:
    """How many shops still come before this one. None: it is not on the list, or it was served."""
    left = [s["id"] for s in stops if not s["done"]]
    return left.index(shop_id) if shop_id in left else None


def track(conn, c: CompanyCtx, order: dict, at: datetime, day: date) -> dict:
    """`order`: one of `shop_orders`. The road server is asked only when the salesman's next stop is this shop."""
    shop_id = c.principal.shop_id
    out = {"order": order, "salesman": None, "before": None, "live": None, "way": None, "shop": None}
    if order["status"] not in ("placed", "part_delivered") or order["delivery_day"] > day or (order["status"] == "part_delivered" and not order["rest_open"]):
        return out
    p = day_params(c.id, day)
    dealer = conn.execute(text("select dealer_id from orders where id = :o and company_id = :c"), {"o": order["id"], "c": c.id}).scalar()
    for m in conn.execute(text(MEN_SQL), p | {"d": dealer}).mappings().all():
        stops = conn.execute(text(SHOPS_SQL), p | dict(s=m["id"], m=m["market_id"])).mappings().all()
        if shop_id not in {s["id"] for s in stops}:
            continue
        out["salesman"] = {"name": m["name"], "phone": m["phone"]}
        before = place_in_line(stops, shop_id)
        if not m["started"] or m["ended"] or before is None:
            return out
        out["before"] = before
        fresh = m["ts"] is not None and (at - m["ts"]).total_seconds() <= 60 * float(get_erp_config()["no_contact_min"].value)
        shop = conn.execute(text("select st_x(geom) lon, st_y(geom) lat from shops where id = :s"), {"s": shop_id}).mappings().one()
        if before == 0 and fresh and shop["lon"] is not None:
            looked(conn, c, m["id"], day, at)
            # shortcut: one question to the road server for each look of a shop; keep the answer for a minute when many shops look at once
            out |= {"live": {"lon": m["lon"], "lat": m["lat"], "at": m["ts"], "source_tag": m["source_tag"]}, "shop": dict(shop),
                    "way": road_way((m["lon"], m["lat"]), (shop["lon"], shop["lat"])) | {"source_tag": "estimated"}}
        return out
    return out
