"""The outbox and the frozen copy of an order. Both are written in the transaction of the order, so neither can be lost or be left over.

A fault in here must never cost an order: each write has its own savepoint, and the worker's sweep finds what is missing."""
import logging
from datetime import datetime

from sqlalchemy import text

from app.trade.prices import PRICE_ON

log = logging.getLogger("collect")

HEAD_SQL = """insert into order_snapshots (order_id, company_id, placed_at, order_day, delivery_day, channel, shop_id, shop_name, shop_type, shop_tier, shop_open,
        lon, lat, gps_guessed, union_id, upazila_id, h3, dealer_id, dealer_km, salesman_id, route_id, order_lon, order_lat, late, source_tag)
    select o.id, o.company_id, coalesce(cast(:at as timestamptz), (select min(ts) from order_events where company_id = o.company_id and order_id = o.id)), o.order_day,
        coalesce((select (detail->>'from')::date from order_events where company_id = o.company_id and order_id = o.id and status = 'moved' order by id limit 1), o.delivery_day), o.channel,
        s.id, s.name, s.shop_type, s.tier, s.closed is null and s.removed_at is null, st_x(s.geom), st_y(s.geom), s.gps_imputed, s.union_or_ward_id, s.upazila_id, s.h3,
        d.id, st_distance(d.point::geography, s.geom::geography) / 1000, o.salesman_id, o.route_id, st_x(v.arrive_point), st_y(v.arrive_point), :late, o.source_tag
    from orders o join shops s on s.id = o.shop_id left join dealers d on d.id = o.dealer_id left join visits v on v.id = o.visit_id
    where o.id = :o and o.company_id = :c on conflict do nothing"""
# `cut`: what the dealer took off when accepting; the first quantity is in the event. Empty for a new order.
# shortcut: one campaign per line, the newest; look the others up by their days when campaigns overlap
LINES_SQL = f"""with cut as (select x.key::int product_id, x.value::int qty from order_events e, jsonb_each_text(e.detail->'ordered') x where e.company_id = :c and e.order_id = :o),
    asked as (select l.product_id, coalesce(c.qty, l.qty) qty, l.unit_price from order_lines l left join cut c using (product_id) where l.order_id = :o
              union all select c.product_id, c.qty, null from cut c where not exists (select 1 from order_lines l where l.order_id = :o and l.product_id = c.product_id))
    insert into order_line_snapshots (order_id, product_id, company_id, qty, unit_price, list_price, mrp, sku, name, brand, category, subcategory, pack_type, case_size,
        on_sale, launched_on, promotion_id, source_tag)
    select o.id, p.id, o.company_id, a.qty, a.unit_price, {PRICE_ON.replace(":day", "o.order_day")}, p.mrp, p.sku, p.name, p.brand, p.category, p.subcategory, p.pack_type, p.case_size,
        p.discontinued_on is null or p.discontinued_on > o.order_day, p.launched_on,
        (select m.id from promotions m where m.company_id = o.company_id and m.removed_at is null and o.order_day between m.from_day and m.to_day
         and (m.products is null or m.products @> to_jsonb(p.id)) order by m.id desc limit 1), o.source_tag
    from asked a join products p on p.id = a.product_id join orders o on o.id = :o where o.company_id = :c on conflict do nothing"""


def take(conn, cid, order_id: int, at: datetime | None, late: bool) -> None:
    """Copy the order as it is now. `late`: made afterwards; prices are those of the order's day, the other facts are today's."""
    p = {"o": order_id, "c": cid, "at": at, "late": late}
    conn.execute(text(HEAD_SQL), p)
    conn.execute(text(LINES_SQL), p)


def placed(conn, cid, order_id: int, at: datetime) -> None:
    """Call once, when a new order and its lines are stored."""
    try:
        with conn.begin_nested():
            take(conn, cid, order_id, at, False)
    except Exception:
        log.exception("no snapshot of order %s; the worker makes it", order_id)


def add(conn, cid, key: str, kind: str, shop_id: int, at: datetime, tag: str, order_id: int | None = None) -> None:
    """The same key again is counted and changes nothing."""
    try:
        with conn.begin_nested():
            conn.execute(text("""insert into data_events (company_id, key, kind, order_id, shop_id, at, source_tag) values (:c, :k, :kind, :o, :s, :at, :t)
                on conflict (company_id, key) do update set repeats = data_events.repeats + 1"""),
                         {"c": cid, "k": key, "kind": kind, "o": order_id, "s": shop_id, "at": at, "t": tag})
    except Exception:
        log.exception("data event %s not stored; the worker's sweep makes it", key)


def order_event(conn, cid, event_id: int, order_id: int, status: str, at: datetime, tag: str) -> None:
    shop = conn.execute(text("select shop_id from orders where id = :o"), {"o": order_id}).scalar()
    add(conn, cid, f"event:{event_id}", status, shop, at, tag, order_id)


def again(conn, cid, order_id: int) -> None:
    """A phone sent an order a second time."""
    try:
        with conn.begin_nested():
            conn.execute(text("""update data_events set repeats = repeats + 1 where company_id = :c
                and id = (select min(id) from data_events where order_id = :o)"""), {"c": cid, "o": order_id})
    except Exception:
        log.exception("repeat of order %s not counted", order_id)
