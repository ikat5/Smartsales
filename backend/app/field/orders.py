"""SR order taking, failed pushes, returns and visit timing (C3). Orders are in pieces; the server sets prices and times."""
import logging
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import NamedTuple

from fastapi import HTTPException
from sqlalchemy import text

from app.alerts import write_alert
from app.collect import events
from app.erp_config import get_erp_config
from app.field.attendance import attendance_of, on_list, today_market
from app.field.checkin import BD, distance_m
from app.field.proof import Proof, end_proof, start_proof
from app.field.visit_alerts import alert_on_end
from app.trade import prices as price_list
from app.pictures import PRODUCT, SHOP
from app.trade import missed_store, stock
from app.trade.dues import balances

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
    return "requested" if kept else "cancelled"  # the dealer answers it, as an order from the shop's own phone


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
        raise HTTPException(409, "No market is assigned to you today. Ask your dealer or manager to assign one.")
    return m


def _shop_on_market(conn, cid, market_id, shop_id, sid, day):
    """The shop's route and position, or 403: an SR works only in the market of today and at the shops on their list of today."""
    row = conn.execute(text("""select rs.route_id, st_x(s.geom) lon, st_y(s.geom) lat from route_shops rs
                               join routes r on r.id = rs.route_id and r.company_id = rs.company_id
                               join shops s on s.id = rs.shop_id
                               where rs.company_id = :c and rs.shop_id = :s and (r.market_id = :m or exists (select 1 from sr_day_shops z
                                 where z.salesman_id = :sr and z.day = :day and z.shop_id = rs.shop_id and z.route_id = rs.route_id))
                               order by r.market_id <> :m, rs.route_id limit 1"""),
                       dict(c=cid, m=market_id, s=shop_id, sr=sid, day=day)).mappings().first()
    if row is None:
        raise HTTPException(403, "This shop is not on your market today.")
    return row


def open_orders(conn, cid, shop_ids: list[int]) -> dict[int, list[dict]]:
    """{shop: orders on their way}. The salesman brings them, and does not write them twice."""
    waiting: dict[int, list[dict]] = {}
    for o in conn.execute(text("""select o.id, o.shop_id, o.order_no, o.status, o.rest_open, o.channel, o.delivery_day,
            (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'qty', l.qty) order by p.name), '[]') from order_lines l join products p on p.id = l.product_id where l.order_id = o.id) items,
            (select coalesce(sum(l.qty * l.unit_price), 0) from order_lines l where l.order_id = o.id) total,
            (select coalesce(sum((l.qty - coalesce((select sum((y->>'delivered')::int + (y->>'returned')::int) from delivery_trips t, jsonb_array_elements(t.lines) y
                where t.order_id = o.id and (y->>'product_id')::int = l.product_id), 0)) * l.unit_price), 0) from order_lines l where l.order_id = o.id) left_total
            from orders o where o.company_id = :c and o.shop_id = any(:ids) and (o.status in ('requested', 'placed') or o.rest_open) order by o.id"""),
                          {"c": cid, "ids": shop_ids}).mappings():
        waiting.setdefault(o["shop_id"], []).append({**{k: v for k, v in o.items() if k != "shop_id"}, "total": float(o["total"]), "left_total": float(o["left_total"])})
    return waiting


def day_plan(conn, cid, sid, day) -> dict:
    """Today's market and the shops of today's list in route order, each with this SR's visit status, why it is on the list and what it owes."""
    market = today_market(conn, cid, sid, day)
    if market is None:
        return {"day": day, "market": None, "routes": []}
    t0, t1 = _day_bounds(day)
    rows = conn.execute(text("""
        select r.id route_id, r.name route, s.id, s.name, s.owner_name, s.phone, s.credit_limit, rs.seq, v.id visit_id, coalesce(z.reasons, '[]'::jsonb) reasons,
               z.moved_from, coalesce(z.missed_days, 0) missed_days, z.only_jobs, z.result, st_x(s.geom) lon, st_y(s.geom) lat, v.outcome, v.verdict, v.left_at, v.visit_ts, s.attrs->>'address' address, """ + SHOP + """ picture,
               case when v.id is null then null when v.left_at is null then 'open'
                    when v.productive then 'ordered' else 'no_order' end status
        from routes r join route_shops rs on rs.route_id = r.id and rs.company_id = r.company_id
        join shops s on s.id = rs.shop_id
        left join sr_day_shops z on z.salesman_id = :sr and z.day = :day and z.shop_id = s.id
        left join lateral (select id, left_at, visit_ts, productive, outcome, coalesce(decision, verdict) verdict from visits v
                           where v.company_id = :c and v.salesman_id = :sr and v.shop_id = s.id and v.arrive_point is not null
                             and v.visit_ts >= :t0 and v.visit_ts < :t1 order by v.visit_ts desc limit 1) v on true
        where r.company_id = :c and (s.closed is null or v.id is not null) and """ + on_list("sr", "day", "m") + " order by z.pos nulls last, r.market_id <> :m, r.id, rs.seq"),
                        dict(c=cid, sr=sid, m=market["id"], t0=t0, t1=t1, day=day)).mappings().all()
    owes = balances(conn, cid, market["dealer_id"], [r["id"] for r in rows]) if market["dealer_id"] else {}
    waiting = open_orders(conn, cid, [r["id"] for r in rows])
    routes: dict[int, dict] = {}
    for n, r in enumerate(rows, 1):
        route = routes.setdefault(r["route_id"], {"id": r["route_id"], "name": r["route"], "shops": []})
        route["shops"].append({k: r[k] for k in ("id", "name", "owner_name", "phone", "seq", "visit_id", "status", "reasons", "moved_from", "missed_days", "only_jobs", "result", "lon", "lat",
                                                "outcome", "verdict", "left_at", "visit_ts", "address", "picture")}
                              | {k: (owes.get(r["id"]) or {}).get(k) for k in ("owed", "promised_day")}
                              | {"credit_limit": None if r["credit_limit"] is None else float(r["credit_limit"])}
                              | {"orders": waiting.get(r["id"], []), "no": n})
    return {"day": day, "market": {"id": market["id"], "name": market["name"]}, "routes": list(routes.values())}


def priced_products(conn, cid, day: date, dealer_id: int | None = None) -> list[dict]:
    """What a salesman can write down today. `free`: pieces no accepted order waits for, or null when the dealer keeps no stock here."""
    free = stock.free_now(conn, cid, dealer_id)
    rows = conn.execute(text(f"""select * from (select p.id, p.name, p.category, {PRODUCT} picture, {price_list.PRICE_ON} price, p.case_size from products p
        where p.company_id = :c and (p.discontinued_on is null or p.discontinued_on > :day)) x where price is not null order by name"""), {"c": cid, "day": day}).mappings().all()
    return [{**r, "price": float(r["price"]), "free": None if free is None else free.get(r["id"], 0)} for r in rows]


def open_visit(conn, cid, sid, shop_id: int, lon: float, lat: float, at: datetime, day: date, tag: str, proof: Proof | None = None) -> dict:
    """Start timing a shop visit. Opening the shop again while the visit is open returns that visit."""
    market = _market_or_409(conn, cid, sid, day)
    shop = _shop_on_market(conn, cid, market["id"], shop_id, sid, day)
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
        start_proof(conn, cid, sid, v["id"], (lon, lat), at, proof or Proof())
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


def end_visit(conn, cid, sid, visit_id: int, lines: list[Line], cancel: bool, at: datetime, day: date, tag: str, user_id=None,
              confirmed_how: str | None = None, deliver_on: date | None = None, outcome: str | None = None, followup_day: date | None = None,
              proof: Proof | None = None, comment: str | None = None) -> dict:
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
    shop = _shop_on_market(conn, cid, market["id"], v["shop_id"], sid, day)
    try:
        kept, refused = split_lines(lines, cancel)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    if outcome and kept:
        raise HTTPException(422, "A visit with an order needs no reason.")
    if followup_day and not day < followup_day <= day + timedelta(days=60):
        raise HTTPException(422, "The day to come back must be after this visit, within 60 days.")
    ids = [x.product_id for x in lines]
    prices = price_list.on_day(conn, cid, day, ids)
    unknown = sorted({x.product_id for x in lines} - prices.keys())
    if unknown:
        raise HTTPException(422, f"Unknown product {unknown}: pick products from the list.")
    if kept and conn.execute(text("select 1 from shops where id = :s and closed is not null"), {"s": v["shop_id"]}).scalar():
        raise HTTPException(409, "This shop is marked as closed. The dealer must open it again before it can order.")
    gone = conn.execute(text("select name from products where id = any(:i) and discontinued_on <= :d order by name"), {"i": [x.product_id for x in kept], "d": day}).scalars().all()
    if gone:
        raise HTTPException(422, f"{', '.join(gone)}: no longer sold. Take it off the order.")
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
                             status, visit_id, channel, created_by, confirmed_how, source_tag)
                             values (:id, :c, :no, :sr, :shop, :route, :dealer, :day, :dd, :st, :v, 'salesman', :u, :how, :tag)"""),
                     dict(id=oid, c=cid, no=no, sr=sid, shop=v["shop_id"], route=shop["route_id"], dealer=dealer, day=day,
                          dd=deliver_on or delivery_day(day), st=status, v=visit_id, u=user_id, how=confirmed_how if kept else None, tag=tag))
        event = conn.execute(text("""insert into order_events (company_id, order_id, ts, status, actor_id, actor_role, source_tag)
                             values (:c, :o, :at, :st, :u, 'sr', :tag) returning id"""), dict(c=cid, o=oid, at=at, st=status, u=user_id, tag=tag)).scalar()
        for x in kept:
            conn.execute(text("insert into order_lines (order_id, product_id, company_id, qty, unit_price, source_tag) "
                              "values (:o, :p, :c, :q, :pr, :tag)"), dict(o=oid, p=x.product_id, c=cid, q=x.qty, pr=prices[x.product_id], tag=tag))
        for x in refused:
            conn.execute(text("""insert into failed_pushes (company_id, day, salesman_id, shop_id, product_id, qty, order_id, visit_id, source_tag)
                                 values (:c, :day, :sr, :shop, :p, :q, :o, :v, :tag)"""),
                         dict(c=cid, day=day, sr=sid, shop=v["shop_id"], p=x.product_id, q=x.qty, o=oid, v=visit_id, tag=tag))
        events.placed(conn, cid, oid, at)
        events.order_event(conn, cid, event, oid, status, at, tag)
        order = {"id": oid, "order_no": no, "status": status, "delivery_day": deliver_on or delivery_day(day),
                 "total": order_total([(x.qty, prices[x.product_id]) for x in kept]), "lines": len(kept)}
    conn.execute(text("update visits set order_id = :o, productive = :p, lines = :n, outcome = :why, followup_day = :f, comment = :note where id = :v"),
                 dict(o=order and order["id"], p=bool(kept), n=len(kept), v=visit_id, why=outcome, f=followup_day, note=comment))
    verdict = end_proof(conn, cid, visit_id, at, proof or Proof())
    missed_store.prove(conn, cid, sid, v["shop_id"], day)
    try:
        with conn.begin_nested():  # an alerting bug must never lose the SR's order
            alert_on_end(conn, cid, sid, visit_id, market["id"], tag)
    except Exception:
        log.exception("visit time alert failed for visit %s; the visit and order are saved", visit_id)
    failed_today = _bump_failed_push_alert(conn, cid, sid, market["id"], at, day, tag) if refused else 0
    return {"visit_id": visit_id, "minutes": visit_minutes(v["visit_ts"], at), "order": order, "failed": len(refused),
            "failed_today": failed_today, "verdict": verdict}


def offline_visit(conn, cid, sid, key: str, shop_id: int, visit_id: int | None, spot: tuple[float, float], lines: list[Line], cancel: bool,
                  started: datetime, ended: datetime, received: date, tag: str, user_id, confirmed_how: str | None,
                  outcome: str | None = None, followup_day: date | None = None, start: Proof | None = None, end: Proof | None = None,
                  comment: str | None = None) -> dict:
    """A visit made without internet, or one that lost the internet before its end. The same key, or a visit that already ended, changes nothing."""
    _lock(conn, f"offline:{cid}:{key}")
    if old := conn.execute(text("select id, order_id from visits where company_id = :c and client_key = :k"), {"c": cid, "k": key}).first():
        if old.order_id:
            events.again(conn, cid, old.order_id)
        return {"saved": "before"}
    day = started.astimezone(BD).date()
    if visit_id is None:
        visit_id = open_visit(conn, cid, sid, shop_id, *spot, started, day, tag, start)["id"]
    v = conn.execute(text("select visit_ts, left_at from visits where id = :v and company_id = :c and salesman_id = :s for update"),
                     {"v": visit_id, "c": cid, "s": sid}).first()
    if v is None:
        raise HTTPException(404, "Visit not found.")
    if v.left_at is not None:
        if order := conn.execute(text("select order_id from visits where id = :v"), {"v": visit_id}).scalar():
            events.again(conn, cid, order)
        return {"saved": "before"}
    day = v.visit_ts.astimezone(BD).date()
    end_visit(conn, cid, sid, visit_id, lines, cancel, max(v.visit_ts, min(ended, _day_bounds(day)[1] - timedelta(seconds=1))), day, tag, user_id,
              confirmed_how, delivery_day(received), outcome, followup_day, end, comment)
    if attendance_of(conn, cid, sid, day) is None:  # taken, because the internet may have failed before Start work; the dealer looks at it
        conn.execute(text("update visits set verdict = 'check', verdict_why = 'not_started' where id = :v and verdict = 'verified'"), {"v": visit_id})
    conn.execute(text("update visits set client_key = :k where id = :v"), {"k": key, "v": visit_id})
    return {"saved": "now"}
