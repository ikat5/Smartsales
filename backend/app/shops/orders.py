"""Orders a shop places itself (ORD-001 to ORD-006), and the dealer's answer. Prices and dealer come from the server."""
import json
from datetime import date, datetime

from fastapi import HTTPException
from sqlalchemy import text

from app.field.orders import Line, _lock, delivery_day, order_no, order_total, split_lines
from app.shops.rules import accepted_quantities


def add_order_event(conn, cid, order_id: int, status: str, at: datetime, actor, role: str, tag: str, reason=None, detail=None) -> None:
    conn.execute(text("""insert into order_events (company_id, order_id, ts, status, actor_id, actor_role, reason, detail, source_tag)
                         values (:c, :o, :ts, :st, :u, :r, :why, cast(:d as jsonb), :tag)"""),
                 dict(c=cid, o=order_id, ts=at, st=status, u=actor, r=role, why=reason, d=json.dumps(detail or {}), tag=tag))


def catalog(conn, cid) -> list[dict]:
    """Products with a trade price. There is no dealer stock yet, so availability is the dealer's answer."""
    rows = conn.execute(text("""select id, name, category, case_size, ptr price, mrp, source_tag from products
                                where company_id = :c and ptr > 0 order by category nulls last, name"""), {"c": cid}).mappings()
    return [{**r, "price": float(r["price"]), "mrp": None if r["mrp"] is None else float(r["mrp"])} for r in rows]


def place(conn, cid, shop_id: int, user_id, client_key: str, lines: list[Line], at: datetime, day: date, tag: str) -> int:
    """Store the order and return its id. The same key again returns the first order."""
    key = f"{shop_id}:{client_key}"
    _lock(conn, f"shop-order:{key}")
    old = conn.execute(text("select id from orders where company_id = :c and client_key = :k"), {"c": cid, "k": key}).scalar()
    if old is not None:
        return old
    try:
        split_lines(lines)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    prices = {p["id"]: p["price"] for p in catalog(conn, cid)}
    gone = [x.product_id for x in lines if x.product_id not in prices]
    if gone:
        raise HTTPException(422, f"Product {gone} is no longer sold. Remove it from the order.")
    way = conn.execute(text("""select rs.route_id, k.dealer_id from route_shops rs join routes r on r.id = rs.route_id
        join markets k on k.id = r.market_id where rs.company_id = :c and rs.shop_id = :s and k.dealer_id is not null
        order by rs.route_id limit 1"""), {"c": cid, "s": shop_id}).first()
    if way is None:
        raise HTTPException(409, "No dealer serves your shop yet, so the order has nowhere to go. Ask the company.")
    oid = conn.execute(text("select nextval(pg_get_serial_sequence('orders', 'id'))")).scalar()
    conn.execute(text("""insert into orders (id, company_id, order_no, shop_id, route_id, dealer_id, order_day, delivery_day, status,
        client_key, source_tag) values (:id, :c, :no, :s, :r, :d, :day, :dd, 'requested', :k, :tag)"""),
                 dict(id=oid, c=cid, no=order_no(day, oid), s=shop_id, r=way.route_id, d=way.dealer_id, day=day, dd=delivery_day(day),
                      k=key, tag=tag))
    conn.execute(text("""insert into order_lines (order_id, product_id, company_id, qty, unit_price, source_tag)
                         values (:o, :p, :c, :q, :pr, :tag)"""),
                 [dict(o=oid, p=x.product_id, c=cid, q=x.qty, pr=prices[x.product_id], tag=tag) for x in lines])
    add_order_event(conn, cid, oid, "requested", at, user_id, "shop", tag)
    return oid


def shop_orders(conn, cid, shop_id: int, order_id: int | None = None) -> list[dict]:
    """The shop's last 100 orders, also those a salesman took, with lines and history."""
    heads = [dict(r) for r in conn.execute(text("""select o.id, o.order_no, o.order_day, o.delivery_day, o.status, o.source_tag, d.name dealer,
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
    for h in heads:
        h["total"] = order_total([(x["qty"], x["unit_price"]) for x in h["lines"]])
    return heads


def answer(conn, cid, order: dict, accept: bool, wanted: dict[int, int] | None, reason: str | None, at: datetime, user_id, role: str) -> None:
    """The dealer's answer to a requested order. `order` is its locked row."""
    if order["status"] != "requested":
        raise HTTPException(409, "This order is already answered.")
    oid, detail = order["id"], {}
    if not accept and not reason:
        raise HTTPException(422, "Write why you reject the order. The shop sees it.")
    if accept:
        old = dict(conn.execute(text("select product_id, qty from order_lines where order_id = :o"), {"o": oid}).tuples().all())
        try:
            new = accepted_quantities(old, wanted)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        cut = {p: q for p, q in new.items() if q != old[p]}
        if cut and not reason:
            raise HTTPException(422, "Write why you send less. The shop sees it.")
        for p, q in cut.items():
            if q:
                conn.execute(text("update order_lines set qty = :q where order_id = :o and product_id = :p"), {"o": oid, "p": p, "q": q})
            else:  # the ordered quantity stays in the event below
                conn.execute(text("delete from order_lines where order_id = :o and product_id = :p"), {"o": oid, "p": p})
        if cut:
            detail = {"ordered": {str(p): old[p] for p in cut}, "accepted": {str(p): q for p, q in cut.items()}}
    status = "placed" if accept else "cancelled"
    conn.execute(text("update orders set status = :st where id = :o"), {"st": status, "o": oid})
    add_order_event(conn, cid, oid, status, at, user_id, role, order["source_tag"], reason, detail)
