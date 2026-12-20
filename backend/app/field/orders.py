"""SR order taking, failed pushes, returns and visit timing (C3). Orders are in pieces; the server sets prices and times."""
import logging
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import NamedTuple

from fastapi import HTTPException
from sqlalchemy import text

from app.alerts import write_alert
from app.erp_config import get_erp_config
from app.field.attendance import today_market
from app.field.checkin import BD, distance_m
from app.field.visit_alerts import alert_on_end

log = logging.getLogger(__name__)


class Line(NamedTuple):
    product_id: int
    qty: int  # pieces
    refused: bool = False


def split_lines(lines: list[Line], cancel: bool = False) -> tuple[list[Line], list[Line]]:
    """(order lines, failed pushes). `cancel` marks every line refused."""
    seen = set()
    for x in lines:
        if x.qty <= 0:
            raise ValueError(f"Quantity for product {x.product_id} must be more than 0.")
        if x.product_id in seen:
            raise ValueError(f"Product {x.product_id} is listed more than once; give each product once.")
        seen.add(x.product_id)
    refused = [x for x in lines if cancel or x.refused]
    return [x for x in lines if not (cancel or x.refused)], refused


def order_status(kept: list[Line]) -> str:
    return "placed" if kept else "cancelled"


def delivery_day(order_day: date) -> date:
    return order_day + timedelta(days=1)


def order_no(order_day: date, order_id: int) -> str:
    return f"{order_day:%y%m%d}-{order_id}"  # the id is unique, so the number is unique per company


def order_total(priced: list[tuple[int, object]]) -> float:
    """Sum of pieces x price over (qty, price) pairs, exact to the paisa."""
    return float(sum(Decimal(str(p)) * q for q, p in priced))


def visit_minutes(arrived: datetime, left: datetime | None) -> float | None:
    return None if left is None else max(0.0, round((left - arrived).total_seconds() / 60, 1))


def _lock(conn, key: str) -> None:
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": key})  # one writer per key until commit


def _day_bounds(day: date) -> tuple[datetime, datetime]:
    start = datetime.combine(day, time.min, tzinfo=BD)
    return start, start + timedelta(days=1)


def _market_or_409(conn, cid, sid, day):
    m = today_market(conn, cid, sid, day)
    if m is None:
        raise HTTPException(409, "No market is assigned to you today. Ask your manager to assign one.")
    return m


def _shop_on_market(conn, cid, market_id, shop_id):
    """The shop's route in today's market and its position, or 403: an SR works only the market assigned to them today."""
    row = conn.execute(text("""select rs.route_id, st_x(s.geom) lon, st_y(s.geom) lat from route_shops rs
                               join routes r on r.id = rs.route_id and r.company_id = rs.company_id
                               join shops s on s.id = rs.shop_id
                               where rs.company_id = :c and r.market_id = :m and rs.shop_id = :s order by rs.route_id limit 1"""),
                       dict(c=cid, m=market_id, s=shop_id)).mappings().first()
    if row is None:
        raise HTTPException(403, "This shop is not on your market today.")
    return row


def day_plan(conn, cid, sid, day) -> dict:
    """Today's market, its routes and shops in route order, each with this SR's visit status today."""
    market = today_market(conn, cid, sid, day)
    if market is None:
        return {"day": day, "market": None, "routes": []}
    t0, t1 = _day_bounds(day)
    rows = conn.execute(text("""
        select r.id route_id, r.name route, s.id, s.name, s.owner_name, rs.seq, v.id visit_id,
               case when v.id is null then null when v.left_at is null then 'open'
                    when v.productive then 'ordered' else 'no_order' end status
        from routes r join route_shops rs on rs.route_id = r.id and rs.company_id = r.company_id
        join shops s on s.id = rs.shop_id
        left join lateral (select id, left_at, productive from visits v
                           where v.company_id = :c and v.salesman_id = :sr and v.shop_id = s.id and v.arrive_point is not null
                             and v.visit_ts >= :t0 and v.visit_ts < :t1 order by v.visit_ts desc limit 1) v on true
        where r.company_id = :c and r.market_id = :m order by r.id, rs.seq"""),
                        dict(c=cid, sr=sid, m=market["id"], t0=t0, t1=t1)).mappings().all()
    routes: dict[int, dict] = {}
    for r in rows:
        route = routes.setdefault(r["route_id"], {"id": r["route_id"], "name": r["route"], "shops": []})
        route["shops"].append({k: r[k] for k in ("id", "name", "owner_name", "seq", "visit_id", "status")})
    return {"day": day, "market": {"id": market["id"], "name": market["name"]}, "routes": list(routes.values())}


def priced_products(conn, cid) -> list[dict]:
    rows = conn.execute(text("select id, name, ptr price, case_size from products where company_id = :c and ptr is not null "
                             "order by name"), {"c": cid}).mappings().all()
    return [{**r, "price": float(r["price"])} for r in rows]


def open_visit(conn, cid, sid, shop_id: int, lon: float, lat: float, at: datetime, day: date, tag: str) -> dict:
    """Start timing a shop visit. Opening the shop again while the visit is open returns that visit."""
    market = _market_or_409(conn, cid, sid, day)
    shop = _shop_on_market(conn, cid, market["id"], shop_id)
    _lock(conn, f"visit:{sid}:{shop_id}")
    t0, t1 = _day_bounds(day)
    # arrive_point is set only by the app, so a visit that came from an upload is never taken over
    v = conn.execute(text("""select id, visit_ts, distance_m from visits where company_id = :c and salesman_id = :sr
                             and shop_id = :s and arrive_point is not null and left_at is null and visit_ts >= :t0 and visit_ts < :t1
                             order by visit_ts desc limit 1"""), dict(c=cid, sr=sid, s=shop_id, t0=t0, t1=t1)).mappings().first()
    if v is None:
        dist = distance_m((lon, lat), (shop["lon"], shop["lat"])) if shop["lon"] is not None else None
        v = conn.execute(text("""insert into visits (company_id, salesman_id, shop_id, visit_ts, arrive_point, distance_m, planned_min,
                                 source_tag) values (:c, :sr, :s, :at, st_setsrid(st_makepoint(:lon, :lat), 4326), :d, :pm, :tag)
                                 returning id, visit_ts, distance_m"""),
                         dict(c=cid, sr=sid, s=shop_id, at=at, lon=lon, lat=lat, d=dist, tag=tag,
                              pm=get_erp_config()["planned_visit_min"].value)).mappings().first()
    return {"id": v["id"], "visit_ts": v["visit_ts"], "distance_m": v["distance_m"]}


def _bump_failed_push_alert(conn, cid, sid, market_id, at: datetime, day: date, tag: str) -> int:
    """One failed_push alert per SR per day; its count is the products refused so far today."""
    _lock(conn, f"failed_push:{sid}:{day}")
    n = conn.execute(text("select count(*) from failed_pushes where company_id = :c and salesman_id = :sr and day = :d"),
                     dict(c=cid, sr=sid, d=day)).scalar()
    done = conn.execute(text("""update alerts set detail = jsonb_build_object('count', cast(:n as int)), ts = :at, seen_at = null
                                where company_id = :c and salesman_id = :sr and day = :d and kind = 'failed_push'"""),
                        dict(n=n, at=at, c=cid, sr=sid, d=day)).rowcount
    if not done:
        write_alert(conn, cid, "failed_push", ts=at, source_tag=tag, salesman_id=sid, market_id=market_id, detail={"count": n})
    return n


def end_visit(conn, cid, sid, visit_id: int, lines: list[Line], cancel: bool, at: datetime, day: date, tag: str) -> dict:
    """Stop the clock on a visit; turn the lines into an order (kept) and failed pushes (refused)."""
    v = conn.execute(text("select id, shop_id, visit_ts, left_at from visits where id = :v and company_id = :c and salesman_id = :sr"),
                     dict(v=visit_id, c=cid, sr=sid)).mappings().first()
    if v is None:
        raise HTTPException(404, "Visit not found.")
    if v["left_at"] is not None:
        raise HTTPException(409, "This visit has already ended; the order was saved the first time.")
    if v["visit_ts"].astimezone(BD).date() != day:
        raise HTTPException(409, "This visit is from an earlier day and can no longer take an order.")
    market = _market_or_409(conn, cid, sid, day)
    shop = _shop_on_market(conn, cid, market["id"], v["shop_id"])
    try:
        kept, refused = split_lines(lines, cancel)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    prices = {r["id"]: r["ptr"] for r in conn.execute(text("select id, ptr from products where company_id = :c and id = any(:ids)"),
                                                      dict(c=cid, ids=[x.product_id for x in lines])).mappings()}
    unknown = sorted({x.product_id for x in lines} - prices.keys())
    if unknown:
        raise HTTPException(422, f"Unknown product {unknown}: pick products from the list.")
    unpriced = [x.product_id for x in kept if prices[x.product_id] is None]
    if unpriced:
        raise HTTPException(422, f"Product {unpriced} has no price yet. Ask your manager to add it.")
    dealer = conn.execute(text("select dealer_id from markets where id = :m and company_id = :c"), dict(m=market["id"], c=cid)).scalar()
    if kept and dealer is None:
        raise HTTPException(409, f"{market['name']} has no dealer yet, so the order has nowhere to go. Ask your manager to set one.")
    if not conn.execute(text("update visits set left_at = :at where id = :v and left_at is null"), dict(at=at, v=visit_id)).rowcount:
        raise HTTPException(409, "This visit has already ended; the order was saved the first time.")
    order = None
    if lines:
        oid = conn.execute(text("select nextval(pg_get_serial_sequence('orders', 'id'))")).scalar()
        status = order_status(kept)
        no = order_no(day, oid)
        conn.execute(text("""insert into orders (id, company_id, order_no, salesman_id, shop_id, route_id, dealer_id, order_day, delivery_day,
                             status, visit_id, source_tag) values (:id, :c, :no, :sr, :shop, :route, :dealer, :day, :dd, :st, :v, :tag)"""),
                     dict(id=oid, c=cid, no=no, sr=sid, shop=v["shop_id"], route=shop["route_id"], dealer=dealer, day=day,
                          dd=delivery_day(day), st=status, v=visit_id, tag=tag))
        for x in kept:
            conn.execute(text("insert into order_lines (order_id, product_id, company_id, qty, unit_price, source_tag) "
                              "values (:o, :p, :c, :q, :pr, :tag)"), dict(o=oid, p=x.product_id, c=cid, q=x.qty, pr=prices[x.product_id], tag=tag))
        for x in refused:
            conn.execute(text("""insert into failed_pushes (company_id, day, salesman_id, shop_id, product_id, qty, order_id, visit_id, source_tag)
                                 values (:c, :day, :sr, :shop, :p, :q, :o, :v, :tag)"""),
                         dict(c=cid, day=day, sr=sid, shop=v["shop_id"], p=x.product_id, q=x.qty, o=oid, v=visit_id, tag=tag))
        order = {"id": oid, "order_no": no, "status": status, "delivery_day": delivery_day(day),
                 "total": order_total([(x.qty, prices[x.product_id]) for x in kept]), "lines": len(kept)}
    conn.execute(text("update visits set order_id = :o, productive = :p, lines = :n where id = :v"),
                 dict(o=order and order["id"], p=bool(kept), n=len(kept), v=visit_id))
    try:
        with conn.begin_nested():  # an alerting bug must never lose the SR's order
            alert_on_end(conn, cid, sid, visit_id, market["id"], tag)
    except Exception:
        log.exception("visit time alert failed for visit %s; the visit and order are saved", visit_id)
    failed_today = _bump_failed_push_alert(conn, cid, sid, market["id"], at, day, tag) if refused else 0
    return {"visit_id": visit_id, "minutes": visit_minutes(v["visit_ts"], at), "order": order, "failed": len(refused),
            "failed_today": failed_today}


def add_return(conn, cid, sid, user_id, shop_id: int, product_id: int, qty: int, reason: str, note: str | None, day: date, tag: str) -> dict:
    if reason not in get_erp_config()["return_reasons"].value:
        raise HTTPException(422, f"Reason '{reason}' is not on the list: {', '.join(get_erp_config()['return_reasons'].value)}.")
    market = _market_or_409(conn, cid, sid, day)
    _shop_on_market(conn, cid, market["id"], shop_id)
    if not conn.execute(text("select 1 from products where id = :p and company_id = :c"), dict(p=product_id, c=cid)).scalar():
        raise HTTPException(422, "Unknown product: pick a product from the list.")
    rid = conn.execute(text("""insert into returns (company_id, day, shop_id, product_id, qty, reason, note, entered_by, entered_role, source_tag)
                               values (:c, :day, :shop, :p, :q, :r, :n, :u, 'sr', :tag) returning id"""),
                       dict(c=cid, day=day, shop=shop_id, p=product_id, q=qty, r=reason, n=note or None, u=user_id, tag=tag)).scalar()
    return {"id": rid}
