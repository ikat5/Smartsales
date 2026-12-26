"""Dealer order inbox (B4): the shop orders a dealer delivers on a day, grouped by market and route, ready to print."""
from datetime import date, timedelta
from itertools import groupby

from sqlalchemy import text

from app.field.orders import order_total

# The dealer owns an order through the market of its route (so a market handed to another dealer takes its orders along);
# an order with no route or no market falls back to the dealer the SR's market gave it. Cancelled orders, and shop
# orders the dealer has not accepted, are not delivered.
ORDERS_SQL = """select o.id, o.order_no, o.status, o.order_day, o.delivery_day, s.name shop, s.owner_name, s.phone,
        r.id route_id, r.name route, m.id market_id, m.name market
    from orders o join shops s on s.id = o.shop_id
    left join routes r on r.id = o.route_id and r.company_id = o.company_id
    left join markets m on m.id = r.market_id and m.company_id = o.company_id
    where o.company_id = :cid and coalesce(m.dealer_id, o.dealer_id) = :did and o.status not in ('cancelled', 'requested')
      and (cast(:day as date) is null or o.delivery_day = :day) and (cast(:oid as bigint) is null or o.id = :oid)
    order by o.id"""
LINES_SQL = """select l.order_id, p.name product, l.qty, l.unit_price from order_lines l join products p on p.id = l.product_id
    where l.company_id = :cid and l.order_id = any(:ids) order by l.order_id, p.name, p.id"""


def default_day(today: date) -> date:
    return today + timedelta(days=1)


def fetch_orders(conn, cid, dealer_id: int, day: date | None = None, order_id: int | None = None) -> list[dict]:
    """Orders of this dealer with their lines and totals. `dealer_id` comes from the token, never from the request."""
    orders = [dict(r) for r in conn.execute(text(ORDERS_SQL), {"cid": cid, "did": dealer_id, "day": day, "oid": order_id}).mappings()]
    lines: dict[int, list[dict]] = {o["id"]: [] for o in orders}
    for r in conn.execute(text(LINES_SQL), {"cid": cid, "ids": list(lines)}).mappings():
        lines[r["order_id"]].append({"product": r["product"], "qty": r["qty"], "unit_price": float(r["unit_price"]),
                                     "total": order_total([(r["qty"], r["unit_price"])])})
    for o in orders:
        o["lines"] = lines[o["id"]]
        o["total"] = order_total([(ln["qty"], ln["unit_price"]) for ln in o["lines"]])
    return orders


def _by(items, key):
    """Groups by `key` = (id, name): named groups in name order, the group with no name last."""
    items = sorted(items, key=lambda o: (key(o)[1] is None, key(o)[1] or "", key(o)[0] or 0))
    return [(k, list(g)) for k, g in groupby(items, key)]


def group_orders(orders: list[dict]) -> list[dict]:
    """Market > route > orders (by id). An order with no route sits in the unnamed route of its market, with no market in the last group."""
    return [{"id": mid, "name": mname,
             "routes": [{"id": rid, "name": rname, "orders": sorted(rows, key=lambda o: o["id"])}
                        for (rid, rname), rows in _by(m_rows, lambda o: (o["route_id"], o["route"]))]}
            for (mid, mname), m_rows in _by(orders, lambda o: (o["market_id"], o["market"]))]
