"""Orders of a shop, whoever enters them (ORD-001 to ORD-008), and the dealer's answer. Prices and dealer come from the server."""
import json
from datetime import date, datetime

from fastapi import HTTPException
from sqlalchemy import text

from app.collect import events
from app.field.orders import Line, _lock, delivery_day, order_no, order_total, split_lines
from app.pictures import PRODUCT
from app.shops.rules import accepted_quantities
from app.trade import amounts, dues, prices, stock


def add_order_event(conn, cid, order_id: int, status: str, at: datetime, actor, role: str, tag: str, reason=None, detail=None) -> None:
    eid = conn.execute(text("""insert into order_events (company_id, order_id, ts, status, actor_id, actor_role, reason, detail, source_tag)
                         values (:c, :o, :ts, :st, :u, :r, :why, cast(:d as jsonb), :tag) returning id"""),
                       dict(c=cid, o=order_id, ts=at, st=status, u=actor, r=role, why=reason, d=json.dumps(detail or {}), tag=tag)).scalar()
    events.order_event(conn, cid, eid, order_id, status, at, tag)


def catalog(conn, cid, day: date, dealer_id: int | None = None) -> list[dict]:
    """Products on sale with the trade price of the day. `in_stock` is null when the dealer keeps no stock here; the dealer's answer decides."""
    free = stock.free_now(conn, cid, dealer_id)
    rows = conn.execute(text(f"""select * from (select p.id, p.name, p.category, {PRODUCT} picture, p.case_size, {prices.PRICE_ON} price, p.mrp, p.source_tag from products p
        where p.company_id = :c and (p.discontinued_on is null or p.discontinued_on > :day)) x where price > 0 order by category nulls last, name"""),
                        {"c": cid, "day": day}).mappings()
    return [{**r, "price": float(r["price"]), "mrp": None if r["mrp"] is None else float(r["mrp"]), "in_stock": None if free is None else free.get(r["id"], 0) > 0} for r in rows]


def dealer_shops(conn, cid, dealer_id: int) -> list[dict]:
    """The shops of the dealer's markets."""
    return [dict(r) for r in conn.execute(text("""select distinct s.id, coalesce(s.name, s.ext_id) as name, s.phone, s.owner_name, s.closed, s.credit_limit::float8 credit_limit, k.name market from markets k
        join routes r on r.market_id = k.id join route_shops rs on rs.route_id = r.id join shops s on s.id = rs.shop_id
        where k.company_id = :c and k.dealer_id = :d order by 2, 1"""), {"c": cid, "d": dealer_id}).mappings()]


def check_open(conn, shop_id: int) -> None:
    if conn.execute(text("select closed from shops where id = :s"), {"s": shop_id}).scalar():
        raise HTTPException(409, "This shop is marked as closed. The dealer must open it again before it can order.")


def place(conn, cid, shop_id: int, user_id, client_key: str, lines: list[Line], at: datetime, day: date, tag: str, channel: str = "shop_app",
          confirmed_how: str = "app", dealer_id: int | None = None, later: bool = False, salesman_id: int | None = None) -> int:
    """Store the order and return its id. The same key again returns the first order. The dealer's own entry (`channel` "dealer") is accepted at once.
    `salesman_id`: the salesman who took it without a visit; it counts as his order."""
    key = f"{shop_id}:{client_key}"
    _lock(conn, f"shop-order:{key}")
    old = conn.execute(text("select id from orders where company_id = :c and client_key = :k"), {"c": cid, "k": key}).scalar()
    if old is not None:
        events.again(conn, cid, old)
        return old
    try:
        split_lines(lines)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    check_open(conn, shop_id)
    prices.apply_due(conn, cid, day, at)
    price = {p["id"]: p["price"] for p in catalog(conn, cid, day)}
    gone = [x.product_id for x in lines if x.product_id not in price]
    if gone:
        raise HTTPException(422, f"Product {gone} is no longer sold. Remove it from the order.")
    way = conn.execute(text("""select rs.route_id, k.dealer_id from route_shops rs join routes r on r.id = rs.route_id
        join markets k on k.id = r.market_id where rs.company_id = :c and rs.shop_id = :s and k.dealer_id is not null
        and (cast(:d as int) is null or k.dealer_id = :d) order by rs.route_id limit 1"""), {"c": cid, "s": shop_id, "d": dealer_id}).first()
    if way is None:
        raise HTTPException(409, "No dealer serves your shop yet, so the order has nowhere to go. Ask the company.")
    status = "placed" if channel == "dealer" else "requested"
    if status == "placed" and not later:
        stock.check_free(conn, cid, way.dealer_id, {x.product_id: x.qty for x in lines})
    oid = conn.execute(text("select nextval(pg_get_serial_sequence('orders', 'id'))")).scalar()
    conn.execute(text("""insert into orders (id, company_id, order_no, shop_id, route_id, dealer_id, order_day, delivery_day, status,
        client_key, channel, created_by, confirmed_how, salesman_id, source_tag)
        values (:id, :c, :no, :s, :r, :d, :day, :dd, :st, :k, :ch, :u, :how, :sr, :tag)"""),
                 dict(id=oid, c=cid, no=order_no(day, oid), s=shop_id, r=way.route_id, d=way.dealer_id, day=day, dd=delivery_day(day),
                      st=status, k=key, ch=channel, u=user_id, how=confirmed_how, sr=salesman_id, tag=tag))
    conn.execute(text("""insert into order_lines (order_id, product_id, company_id, qty, unit_price, source_tag)
                         values (:o, :p, :c, :q, :pr, :tag)"""),
                 [dict(o=oid, p=x.product_id, c=cid, q=x.qty, pr=price[x.product_id], tag=tag) for x in lines])
    events.placed(conn, cid, oid, at)
    add_order_event(conn, cid, oid, status, at, user_id, {"shop_app": "shop", "salesman": "sr"}.get(channel, channel), tag)
    return oid


def cancel(conn, cid, shop_id: int, order_id: int, at: datetime, user_id) -> None:
    """The shop takes its order back, as long as the dealer has not answered."""
    o = conn.execute(text("select status, source_tag from orders where id = :o and company_id = :c and shop_id = :s for update"),
                     {"o": order_id, "c": cid, "s": shop_id}).first()
    if o is None:
        raise HTTPException(404, "Order not found.")
    if o.status != "requested":
        raise HTTPException(409, "The dealer already answered this order. Call the dealer to change it.")
    conn.execute(text("update orders set status = 'cancelled' where id = :o"), {"o": order_id})
    add_order_event(conn, cid, order_id, "cancelled", at, user_id, "shop", o.source_tag)


def shop_orders(conn, cid, shop_id: int, order_id: int | None = None) -> list[dict]:
    """The shop's last 100 orders, also those a salesman took, with lines and history."""
    heads = [dict(r) for r in conn.execute(text("""select o.id, o.order_no, o.order_day, o.delivery_day, o.status, o.source_tag, o.rest_open, o.channel, d.name dealer,
        d.phone dealer_phone, o.salesman_id is null own from orders o left join dealers d on d.id = o.dealer_id
        where o.company_id = :c and o.shop_id = :s and (cast(:o as bigint) is null or o.id = :o) order by o.id desc limit 100"""),
                                           {"c": cid, "s": shop_id, "o": order_id}).mappings()]
    by = {h["id"]: h for h in heads}
    for h in heads:
        h["lines"], h["events"] = [], []
    p = {"c": cid, "ids": list(by)}
    for r in conn.execute(text("""select l.order_id, l.product_id, p.name, l.qty, l.unit_price, l.delivered_qty from order_lines l
        join products p on p.id = l.product_id where l.company_id = :c and l.order_id = any(:ids) order by p.name"""), p).mappings():
        by[r["order_id"]]["lines"].append({"product_id": r["product_id"], "name": r["name"], "qty": r["qty"],
                                           "unit_price": float(r["unit_price"]), "delivered_qty": r["delivered_qty"]})
    for r in conn.execute(text("""select order_id, ts, status, actor_role, reason from order_events
                                  where company_id = :c and order_id = any(:ids) order by id"""), p).mappings():
        by[r["order_id"]]["events"].append({k: r[k] for k in ("ts", "status", "actor_role", "reason")})
    trips: dict[int, list] = {}
    for r in conn.execute(text("select order_id, lines from delivery_trips where company_id = :c and order_id = any(:ids)"), p).mappings():
        trips.setdefault(r["order_id"], []).append(r)
    for h in heads:
        h["total"] = order_total([(x["qty"], x["unit_price"]) for x in h["lines"]])
        h["delivered_total"] = amounts.total((x["delivered_qty"] or 0, x["unit_price"]) for x in h["lines"])
        h |= amounts.of_order(h["lines"], h["status"], h["rest_open"], trips.get(h["id"], []))
    return heads


def answer(conn, cid, order: dict, accept: bool, wanted: dict[int, int] | None, reason: str | None, at: datetime, user_id, role: str,
           later: bool = False, limit_ok: bool = False) -> None:
    """The dealer's answer to a requested order. `order` is its locked row. `limit_ok`: yes, although the shop goes over its credit limit."""
    if order["status"] != "requested":
        raise HTTPException(409, "This order is already answered.")
    oid, detail = order["id"], {}
    if not accept and not reason:
        raise HTTPException(422, "Write why you reject the order. The shop sees it.")
    if accept:
        old = dict(conn.execute(text("select product_id, qty from order_lines where order_id = :o"), {"o": oid}).all())
        try:
            new = accepted_quantities(old, wanted)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        cut = {p: q for p, q in new.items() if q != old[p]}
        if cut and not reason:
            raise HTTPException(422, "Write why you send less. The shop sees it.")
        price = dict(conn.execute(text("select product_id, unit_price from order_lines where order_id = :o"), {"o": oid}).all())
        over = dues.over_limit(conn, cid, order["dealer_id"], order["shop_id"], sum(q * price[p] for p, q in new.items())) if order["dealer_id"] else 0
        if over and not limit_ok:
            raise HTTPException(428, f"This order takes the shop ৳{over:,.2f} over its credit limit. Approve that, or send less.")
        if over:
            detail["over_limit"] = float(over)
        if later:
            detail["later"] = True
        else:
            stock.check_free(conn, cid, order["dealer_id"], new)
        for p, q in cut.items():
            if q:
                conn.execute(text("update order_lines set qty = :q where order_id = :o and product_id = :p"), {"o": oid, "p": p, "q": q})
            else:  # the ordered quantity stays in the event below
                conn.execute(text("delete from order_lines where order_id = :o and product_id = :p"), {"o": oid, "p": p})
        if cut:
            detail |= {"ordered": {str(p): old[p] for p in cut}, "accepted": {str(p): q for p, q in cut.items()}}
    status = "placed" if accept else "cancelled"
    conn.execute(text("update orders set status = :st where id = :o"), {"st": status, "o": oid})
    add_order_event(conn, cid, oid, status, at, user_id, role, order["source_tag"], reason, detail)
