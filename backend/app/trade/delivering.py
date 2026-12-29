"""Bring an order to the shop: by the dealer or by a salesman, in one or several trips. One function, so both follow the same rules."""
import json
from datetime import date, datetime
from decimal import Decimal

from fastapi import HTTPException
from pydantic import AliasChoices, BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.clock import today
from app.shops.orders import add_order_event
from app.trade import dues, stock
from app.trade.delivery import DeliveryLineInput, OrderLineSpec, allowed_return_reasons, validate_collected_amount, validate_delivery

SPOILED = ("damaged", "expired_or_near_expiry")  # refused for this reason: the goods are not sold again


class DeliveryLineIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    product_id: int = Field(gt=0)
    delivered_qty: int | None = Field(default=None, ge=0, le=100_000)
    returned_qty: int = Field(default=0, ge=0, le=100_000)
    return_reason: str | None = Field(default=None, max_length=40)
    return_note: str | None = Field(default=None, max_length=500)


class DeliverIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lines: list[DeliveryLineIn] = Field(default_factory=list, max_length=500)
    collected_amount: Decimal | None = Field(default=None, ge=0, le=100_000_000, validation_alias=AliasChoices("collected_amount", "amount_collected"))
    method: dues.Method = "cash"
    promised_day: date | None = None  # when the shop will pay the rest
    next_day: date | None = None  # the goods that are missing come on this day; empty: they stay pending on the day that was agreed
    close_rest: bool = False  # the shop does not want the missing goods any more
    note: str | None = Field(default=None, max_length=500)
    client_key: str | None = Field(None, min_length=8, max_length=64)
    lon: float | None = Field(None, ge=-180, le=180)  # where the phone is; a proof, never a condition
    lat: float | None = Field(None, ge=-90, le=90)


class FailedIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=500)
    next_day: date | None = None
    client_key: str | None = Field(None, min_length=8, max_length=64)


def open_order(conn, cid, order_id: int) -> dict | None:
    """The locked order, with the dealer who serves it."""
    r = conn.execute(text("""select o.id, o.order_no, o.shop_id, o.dealer_id own_dealer_id, o.status, o.rest_open, o.source_tag, coalesce(o.dealer_id, m.dealer_id) dealer_id
        from orders o left join routes r on r.id = o.route_id and r.company_id = o.company_id
        left join markets m on m.id = r.market_id and m.company_id = o.company_id
        where o.id = :o and o.company_id = :c for update of o"""), {"o": order_id, "c": cid}).mappings().first()
    return r and dict(r)


def _before(conn, order_id: int) -> dict[int, tuple[int, int]]:
    """{product: (delivered, refused)} of the trips so far."""
    return {r.product_id: (int(r.d), int(r.r)) for r in conn.execute(text("""select (x->>'product_id')::int product_id, sum((x->>'delivered')::int) d,
        sum((x->>'returned')::int) r from delivery_trips t, jsonb_array_elements(t.lines) x where t.order_id = :o group by 1"""), {"o": order_id})}


def open_lines(conn, cid, order_id: int) -> list[dict]:
    before = _before(conn, order_id)
    return [{**r, "unit_price": float(r["unit_price"]), "left": r["qty"] - sum(before.get(r["product_id"], (0, 0)))}
            for r in conn.execute(text("""select l.product_id, p.sku, p.name product_name, l.qty, l.unit_price from order_lines l join products p on p.id = l.product_id
                where l.order_id = :o and l.company_id = :c order by p.name"""), {"o": order_id, "c": cid}).mappings()]


def _may_deliver(o: dict) -> None:
    if o["status"] == "cancelled":
        raise HTTPException(409, "Cancelled orders cannot be delivered.")
    if o["status"] == "requested":
        raise HTTPException(409, "Accept this order before you record its delivery.")
    if o["status"] != "placed" and not o["rest_open"]:
        raise HTTPException(409, "Delivery already recorded for this order.")


def _again(conn, cid, order_id: int, key: str | None) -> bool:
    """This trip is already stored: the phone sent it twice."""
    old = key and conn.execute(text("select order_id from delivery_trips where company_id = :c and client_key = :k"), {"c": cid, "k": key}).scalar()
    if old and old != order_id:
        raise HTTPException(409, "This key belongs to the delivery of another order.")
    return bool(old)


def _trip(conn, cid, order_id: int, at, outcome: str, user_id, role: str, tag: str, salesman_id, key, reason=None, lines=(), amount=None, method=None, lon=None, lat=None) -> None:
    conn.execute(text("""insert into delivery_trips (company_id, order_id, at, outcome, reason, lines, amount_collected, method, salesman_id, client_key,
        entered_by, entered_role, source_tag, lon, lat) values (:c, :o, :at, :out, :why, cast(:l as jsonb), :amt, :m, :sr, :k, :u, :r, :t, :lon, :lat)"""),
                 dict(lon=lon, lat=lat, c=cid, o=order_id, at=at, out=outcome, why=reason, l=json.dumps(list(lines)), amt=amount, m=method, sr=salesman_id, k=key,
                      u=user_id, r=role, t=tag))


def _check_next(day: date | None, now_day: date) -> None:
    if day and day < now_day:
        raise HTTPException(422, "The next delivery day must be today or later.")


def fail(conn, cid, o: dict, body: FailedIn, at: datetime, user_id, role: str, tag: str, salesman_id: int | None = None) -> None:
    """Nobody took the goods. The order stays open, and the reason is kept."""
    if _again(conn, cid, o["id"], body.client_key):
        return
    _may_deliver(o)
    _check_next(body.next_day, today(at))
    _trip(conn, cid, o["id"], at, "failed", user_id, role, tag, salesman_id, body.client_key, reason=body.reason)
    if body.next_day:
        conn.execute(text("update orders set delivery_day = :d where id = :o"), {"d": body.next_day, "o": o["id"]})
    add_order_event(conn, cid, o["id"], "failed", at, user_id, role, tag, body.reason)


def deliver(conn, cid, o: dict, body: DeliverIn, at: datetime, user_id, role: str, tag: str, salesman_id: int | None = None, dealer_id: int | None = None) -> None:
    """One trip. Goods come from the store, or from the stock of the salesman who brings them."""
    oid, day = o["id"], today(at)
    if _again(conn, cid, oid, body.client_key):
        return
    _may_deliver(o)
    _check_next(body.next_day, day)
    before = _before(conn, oid)
    rows = conn.execute(text("""select l.product_id, l.qty, l.unit_price, p.name from order_lines l join products p on p.id = l.product_id
        where l.order_id = :o and l.company_id = :c order by l.product_id"""), {"o": oid, "c": cid}).mappings().all()
    left = {r["product_id"]: r["qty"] - sum(before.get(r["product_id"], (0, 0))) for r in rows}
    specs = [OrderLineSpec(r["product_id"], left[r["product_id"]], r["unit_price"], r["name"]) for r in rows]
    try:
        collected = validate_collected_amount(body.collected_amount)
        plan = validate_delivery(specs, [DeliveryLineInput(x.product_id, x.delivered_qty, x.returned_qty, x.return_reason, x.return_note) for x in body.lines],
                                 allowed_return_reasons())
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    rest = sum(x.ordered_qty - x.delivered_qty - x.returned_qty for x in plan.lines)
    if body.next_day and not rest:
        raise HTTPException(422, "Nothing is left to bring, so no next delivery day is needed.")
    if body.next_day and body.close_rest:
        raise HTTPException(422, "Either the missing goods come on another day, or they do not come. Choose one.")
    if rest and not body.close_rest and not plan.delivered_qty and not plan.returned_qty:
        raise HTTPException(422, "Nothing was delivered. Record it as a failed delivery, with the reason.")

    dealer = o["dealer_id"] or dealer_id
    if stock.tracked(conn, cid, dealer):
        stock.lock(conn, dealer)
        p = dict(at=at, user_id=user_id, role=role, tag=tag, salesman_id=salesman_id, order_id=oid)
        src = "sr" if salesman_id else "dealer"
        stock.move(conn, cid, dealer, "deliver", src, "shop", {x.product_id: x.delivered_qty for x in plan.lines}, **p)
        stock.move(conn, cid, dealer, "damage", src, "damaged", {x.product_id: x.returned_qty for x in plan.lines if x.return_reason in SPOILED}, **p)

    _trip(conn, cid, oid, at, "delivered", user_id, role, tag, salesman_id, body.client_key, body.note,
          [{"product_id": x.product_id, "delivered": x.delivered_qty, "returned": x.returned_qty} for x in plan.lines], collected,
          body.method if collected else None, body.lon, body.lat)
    # an unknown amount stays unknown: adding a later trip must not turn it into a number
    conn.execute(text("""insert into deliveries (order_id, company_id, delivered_at, amount_collected, entered_by, source_tag) values (:o, :c, :at, :a, :u, :t)
        on conflict (order_id) do update set delivered_at = excluded.delivered_at, entered_by = excluded.entered_by,
        amount_collected = deliveries.amount_collected + excluded.amount_collected"""), dict(o=oid, c=cid, at=at, a=collected, u=user_id, t=tag))
    for x in plan.lines:
        conn.execute(text("update order_lines set delivered_qty = :q where order_id = :o and product_id = :p and company_id = :c"),
                     {"q": before.get(x.product_id, (0, 0))[0] + x.delivered_qty, "o": oid, "p": x.product_id, "c": cid})
    clean = plan.status == "delivered" and not any(r for _, r in before.values())
    status = "delivered" if clean else "part_delivered"
    conn.execute(text("""update orders set status = :st, rest_open = :open, dealer_id = coalesce(dealer_id, :d), delivery_day = coalesce(:next, delivery_day)
                         where id = :o and company_id = :c"""),
                 {"st": status, "open": bool(rest) and not body.close_rest, "d": dealer, "next": body.next_day, "o": oid, "c": cid})
    add_order_event(conn, cid, oid, status, at, user_id, role, tag, body.note, {"next_day": str(body.next_day)} if body.next_day else None)
    for x in plan.lines:
        if x.returned_qty:
            conn.execute(text("""insert into returns (company_id, day, shop_id, product_id, qty, reason, note, order_id, entered_by, entered_role, dealer_id, source_tag)
                values (:c, :day, :s, :p, :q, :why, :n, :o, :u, :r, :d, :t)"""),
                         dict(c=cid, day=day, s=o["shop_id"], p=x.product_id, q=x.returned_qty, why=x.return_reason, n=x.return_note, o=oid, u=user_id,
                              r="sr" if salesman_id else "dealer", d=dealer, t=tag))
    if body.promised_day:
        if collected is None or collected >= plan.delivered_value:
            raise HTTPException(422, "Enter the money you collected. A payment day is only for a delivery that is not fully paid.")
        if dealer is None:
            raise HTTPException(409, "This order has no dealer, so a payment day cannot be kept.")
        dues.add_entry(conn, cid, dealer, o["shop_id"], dues.EntryIn(promised_day=body.promised_day), day, at, user_id, role, tag)
    elif dealer is not None:
        dues.close_if_paid(conn, cid, dealer, o["shop_id"], at)


def _started_to_deliver(conn, order_id: int) -> bool:
    return bool(conn.execute(text("select 1 from delivery_trips where order_id = :o and outcome = 'delivered' limit 1"), {"o": order_id}).scalar())


def move_day(conn, cid, o: dict, day: date, reason: str | None, at: datetime, user_id, role: str) -> None:
    """The goods come on another day. The old day stays in the event."""
    _may_deliver(o)
    _check_next(day, today(at))
    old = conn.execute(text("select delivery_day from orders where id = :o"), {"o": o["id"]}).scalar()
    if old == day:
        return
    conn.execute(text("update orders set delivery_day = :d where id = :o"), {"d": day, "o": o["id"]})
    add_order_event(conn, cid, o["id"], "moved", at, user_id, role, o["source_tag"], reason, {"from": str(old), "to": str(day)})


def cancel(conn, cid, o: dict, reason: str, at: datetime, user_id, role: str) -> None:
    """The dealer takes back an accepted order of which nothing was delivered. Stock is only promised to it, so no goods move; money entries stay."""
    if o["status"] == "cancelled":
        raise HTTPException(409, "This order is already cancelled.")
    if o["status"] == "requested":
        raise HTTPException(409, "This order waits for your answer. Reject it instead.")
    if o["status"] != "placed" or _started_to_deliver(conn, o["id"]):
        raise HTTPException(409, "Goods of this order were already delivered. Close the rest of it instead.")
    conn.execute(text("update orders set status = 'cancelled' where id = :o"), {"o": o["id"]})
    add_order_event(conn, cid, o["id"], "cancelled", at, user_id, role, o["source_tag"], reason)


def close_rest(conn, cid, o: dict, reason: str, at: datetime, user_id, role: str, tag: str) -> None:
    """The missing goods will not come. What was delivered stays as it is."""
    if not o["rest_open"]:
        raise HTTPException(409, "This order has no open rest.")
    conn.execute(text("update orders set rest_open = false where id = :o"), {"o": o["id"]})
    add_order_event(conn, cid, o["id"], "rest_closed", at, user_id, role, tag, reason)
