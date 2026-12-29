"""Dealer delivery and returns endpoints (B5). Mounted under /trade by routers/trade.py."""
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.clock import now
from app.db import get_engine
from app.pictures import PRODUCT, SHOP
from app.security import CompanyCtx, assert_own_dealer, company_for
from app.shops.orders import answer
from app.trade import amounts, delivering, invoices, photos
from app.trade.delivering import DeliverIn, FailedIn, close_rest, deliver, fail, open_order
from app.trade.delivery import ORDER_STATUSES, allowed_return_reasons
from app.trade.dues import balances

router = APIRouter(prefix="/dealer", tags=["trade"])
DEALER_OR_MGMT = Depends(company_for("company_user", "dealer"))


def _writable_dealer_or_mgmt(c: CompanyCtx = DEALER_OR_MGMT) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only. Ask an admin for your own company to add data.")
    return c


class AcceptLineIn(BaseModel):
    product_id: int = Field(gt=0)
    qty: int = Field(ge=0, le=100_000)


class AcceptIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lines: list[AcceptLineIn] = Field(default_factory=list, max_length=500)  # only the products with a smaller quantity
    reason: str | None = Field(default=None, max_length=500)
    later: bool = False  # accept although the stock is not here yet
    limit_ok: bool = False  # accept although the shop goes over its credit limit


class RejectIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=500)


class DayIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    day: date
    reason: str | None = Field(default=None, max_length=500)


_ORDER_HEADER_SQL = f"""
    select o.id, o.order_no, o.order_day, o.delivery_day, o.status, o.dealer_id, o.salesman_id,
           sm.name as salesman_name, o.shop_id, s.name as shop_name, s.owner_name as shop_owner,
           s.phone as shop_phone, {SHOP} shop_picture, s.credit_limit,
           (select min(e.ts) from order_events e where e.order_id = o.id) taken_at, o.route_id, r.name as route_name, m.name as market_name,
           m.dealer_id as market_dealer_id, o.source_tag, o.channel, o.confirmed_how, o.rest_open,
           d.delivered_at, d.amount_collected, d.entered_by as delivery_entered_by,
           d.source_tag as delivery_source_tag
    from orders o
    join shops s on s.id = o.shop_id and s.company_id = o.company_id
    left join salesmen sm on sm.id = o.salesman_id and sm.company_id = o.company_id
    left join routes r on r.id = o.route_id and r.company_id = o.company_id
    left join markets m on m.id = r.market_id and m.company_id = o.company_id
    left join deliveries d on d.order_id = o.id and d.company_id = o.company_id
    where o.company_id = :cid
"""


def _dealer_owns_order(order_dealer_id: int | None, market_dealer_id: int | None, dealer_id: int) -> bool:
    return order_dealer_id == dealer_id or (order_dealer_id is None and market_dealer_id == dealer_id)


def _hydrate_orders(conn, cid: UUID, headers: list[dict]) -> list[dict]:
    if not headers:
        return []
    oids = [h["id"] for h in headers]
    line_rows = conn.execute(
        text(f"""select ol.order_id, ol.product_id, p.sku, p.name as product_name, {PRODUCT} picture, ol.qty, ol.unit_price, ol.delivered_qty
                from order_lines ol
                join products p on p.id = ol.product_id and p.company_id = ol.company_id
                where ol.company_id = :cid and ol.order_id = any(:oids)
                order by ol.order_id, p.name, ol.product_id"""),
        {"cid": cid, "oids": oids},
    ).mappings().all()
    ret_rows = conn.execute(
        text("""select rt.id, rt.order_id, rt.day, rt.product_id, p.sku, p.name as product_name,
                       rt.qty, rt.reason, rt.note, rt.entered_role, rt.source_tag
                from returns rt
                join products p on p.id = rt.product_id and p.company_id = rt.company_id
                where rt.company_id = :cid and rt.order_id = any(:oids)
                order by rt.order_id, rt.id"""),
        {"cid": cid, "oids": oids},
    ).mappings().all()

    lines_by_order: dict[int, list[dict]] = {oid: [] for oid in oids}
    for row in line_rows:
        lines_by_order[row["order_id"]].append(
            {
                "product_id": row["product_id"],
                "sku": row["sku"],
                "product_name": row["product_name"],
                "picture": row["picture"],
                "qty": int(row["qty"]),
                "unit_price": float(row["unit_price"]),
                "delivered_qty": None if row["delivered_qty"] is None else int(row["delivered_qty"]),
            }
        )

    returns_by_order: dict[int, list[dict]] = {oid: [] for oid in oids}
    for row in ret_rows:
        returns_by_order[row["order_id"]].append(
            {
                "id": row["id"],
                "day": row["day"].isoformat(),
                "product_id": row["product_id"],
                "sku": row["sku"],
                "product_name": row["product_name"],
                "qty": int(row["qty"]),
                "reason": row["reason"],
                "note": row["note"],
                "entered_role": row["entered_role"],
                "source_tag": row["source_tag"],
            }
        )

    trips: dict[int, list[dict]] = {oid: [] for oid in oids}
    for r in conn.execute(text("""select t.order_id, t.at, t.outcome, t.reason, t.lines, t.amount_collected, t.method, t.lon, t.lat, coalesce(m.name, m.ext_id) as salesman
            from delivery_trips t left join salesmen m on m.id = t.salesman_id where t.company_id = :cid and t.order_id = any(:oids) order by t.id"""),
                          {"cid": cid, "oids": oids}).mappings():
        trips[r["order_id"]].append({**{k: v for k, v in r.items() if k != "order_id"},
                                     "amount_collected": None if r["amount_collected"] is None else float(r["amount_collected"])})
    events: dict[int, list[dict]] = {oid: [] for oid in oids}
    for r in conn.execute(text("""select order_id, ts, status, actor_role, reason, detail from order_events where company_id = :cid and order_id = any(:oids) order by id"""),
                          {"cid": cid, "oids": oids}).mappings():
        events[r["order_id"]].append({k: r[k] for k in ("ts", "status", "actor_role", "reason", "detail")})
    proof = photos.of(conn, cid, order_ids=oids)
    out: list[dict] = []
    for h in headers:
        oid = h["id"]
        lines = lines_by_order[oid]
        ordered_qty = sum(x["qty"] for x in lines)
        delivered_qty = sum((x["delivered_qty"] or 0) for x in lines)
        ordered_val = float(sum((Decimal(str(x["unit_price"])) * x["qty"] for x in lines), Decimal("0")))
        delivered_val = float(
            sum((Decimal(str(x["unit_price"])) * (x["delivered_qty"] or 0) for x in lines), Decimal("0"))
        )
        collected = None if h["amount_collected"] is None else float(h["amount_collected"])
        delivery_info = (
            None
            if h["delivered_at"] is None
            else {
                "order_id": oid,
                "delivered_at": h["delivered_at"].isoformat(),
                "collected_amount": collected,
                "entered_by": None if h["delivery_entered_by"] is None else str(h["delivery_entered_by"]),
                "source_tag": h["delivery_source_tag"],
            }
        )
        out.append(
            {
                "id": oid,
                "order_no": h["order_no"],
                "order_day": h["order_day"].isoformat(),
                "delivery_day": h["delivery_day"].isoformat(),
                "status": h["status"],
                "dealer_id": h["dealer_id"],
                "salesman_id": h["salesman_id"],
                "salesman_name": h["salesman_name"],
                "shop_id": h["shop_id"],
                "shop_name": h["shop_name"],
                "shop_owner": h["shop_owner"],
                "shop_phone": h["shop_phone"],
                "shop_picture": h["shop_picture"],
                "taken_at": h["taken_at"],
                "route_id": h["route_id"],
                "route_name": h["route_name"],
                "market_name": h["market_name"],
                "ordered_qty": ordered_qty,
                "delivered_qty": delivered_qty,
                "ordered_total_value": ordered_val,
                "delivered_total_value": delivered_val,
                "collected_amount": collected,
                "delivery": delivery_info,
                "lines": lines,
                "returns": returns_by_order[oid],
                "source_tag": h["source_tag"],
                "channel": h["channel"],
                "confirmed_how": h["confirmed_how"],
                "rest_open": h["rest_open"],
                "trips": trips[oid],
                "events": events[oid],
                **amounts.of_order(lines, h["status"], h["rest_open"], trips[oid]),
                "photos": proof.get(("order", oid), []),
                "credit_limit": None if h["credit_limit"] is None else float(h["credit_limit"]),
            }
        )
    return out


def _fetch_one_order(conn, c: CompanyCtx, order_id: int) -> dict:
    row = conn.execute(
        text(_ORDER_HEADER_SQL + " and o.id = :oid"),
        {"cid": c.id, "oid": order_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(404, "Order not found.")
    if c.principal.role == "dealer" and not _dealer_owns_order(row["dealer_id"], row["market_dealer_id"], c.principal.dealer_id):
        raise HTTPException(404, "Order not found.")
    return _hydrate_orders(conn, c.id, [dict(row)])[0]


@router.get("/orders")
def list_dealer_orders(
    dealer_id: int | None = Query(None, gt=0),
    day: date | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    status: str | None = Query(None),
    c: CompanyCtx = DEALER_OR_MGMT,
):
    if status is not None and status not in ORDER_STATUSES:
        raise HTTPException(422, f"Status must be one of: {', '.join(ORDER_STATUSES)}.")
    if c.principal.role == "dealer":
        if dealer_id is not None:
            assert_own_dealer(c.principal, dealer_id)
        effective_dealer_id = c.principal.dealer_id
    else:
        effective_dealer_id = dealer_id

    clauses = []
    params: dict = {"cid": c.id}
    if effective_dealer_id is not None:
        clauses.append("(o.dealer_id = :did or (o.dealer_id is null and m.dealer_id = :did))")
        params["did"] = effective_dealer_id
    if day is not None:
        clauses.append("o.delivery_day = :day")
        params["day"] = day
    if date_from is not None:
        clauses.append("o.delivery_day >= :dfrom")
        params["dfrom"] = date_from
    if date_to is not None:
        clauses.append("o.delivery_day <= :dto")
        params["dto"] = date_to
    if status is not None:
        clauses.append("o.status = :status")
        params["status"] = status

    where_extra = (" and " + " and ".join(clauses)) if clauses else ""
    sql = _ORDER_HEADER_SQL + where_extra + " order by o.delivery_day desc, o.id desc"
    with get_engine().connect() as conn:
        headers = [dict(r) for r in conn.execute(text(sql), params).mappings().all()]
        orders = _hydrate_orders(conn, c.id, headers)
        if effective_dealer_id is not None:  # before accepting, the dealer sees what the shop still owes
            owes = balances(conn, c.id, effective_dealer_id, list({o["shop_id"] for o in orders if o["status"] == "requested"}))
            for o in orders:
                if o["status"] == "requested":
                    o["shop_owed"] = (owes.get(o["shop_id"]) or {}).get("owed", 0.0)
    return {"orders": orders, "return_reasons": list(allowed_return_reasons())}


@router.get("/orders/{order_id}")
def get_dealer_order(order_id: int, c: CompanyCtx = DEALER_OR_MGMT):
    with get_engine().connect() as conn:
        order = _fetch_one_order(conn, c, order_id)
    return {**order, "return_reasons": list(allowed_return_reasons())}


def _answer(order_id: int, c: CompanyCtx, at: datetime, accept: bool, wanted: dict[int, int] | None, reason: str | None, later: bool = False, limit_ok: bool = False):
    with get_engine().begin() as conn:
        row = conn.execute(text("""select o.id, o.status, o.source_tag, o.dealer_id, o.shop_id, m.dealer_id market_dealer_id from orders o
                                   left join routes r on r.id = o.route_id left join markets m on m.id = r.market_id
                                   where o.id = :o and o.company_id = :c for update of o"""), {"o": order_id, "c": c.id}).mappings().first()
        if row is None or (c.principal.role == "dealer"
                           and not _dealer_owns_order(row["dealer_id"], row["market_dealer_id"], c.principal.dealer_id)):
            raise HTTPException(404, "Order not found.")
        answer(conn, c.id, dict(row) | {"dealer_id": row["dealer_id"] or row["market_dealer_id"]}, accept, wanted, reason, at, c.principal.user_id,
               c.principal.role, later, limit_ok)
        return _fetch_one_order(conn, c, order_id)


@router.post("/orders/{order_id}/accept")
def accept_order(order_id: int, body: AcceptIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    """Accept a shop's own order, whole or with smaller quantities. It then joins the delivery list."""
    return _answer(order_id, c, at, True, {x.product_id: x.qty for x in body.lines}, body.reason or None, body.later, body.limit_ok)


@router.post("/orders/{order_id}/reject")
def reject_order(order_id: int, body: RejectIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    return _answer(order_id, c, at, False, None, body.reason)


def _own_order(conn, c: CompanyCtx, order_id: int) -> dict:
    o = open_order(conn, c.id, order_id)
    if o is None or (c.principal.role == "dealer" and o["dealer_id"] != c.principal.dealer_id):
        raise HTTPException(404, "Order not found.")
    return o


@router.post("/orders/{order_id}/deliver")
def record_delivery(order_id: int, body: DeliverIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    """One trip to the shop. With `next_day` the missing goods stay on the order and come later."""
    with get_engine().begin() as conn:
        deliver(conn, c.id, _own_order(conn, c, order_id), body, at, c.principal.user_id, c.principal.role, "real", dealer_id=c.principal.dealer_id)
        updated = _fetch_one_order(conn, c, order_id)
    return {**updated, "return_reasons": list(allowed_return_reasons())}


@router.get("/orders/{order_id}/invoices")
def order_invoices(order_id: int, c: CompanyCtx = DEALER_OR_MGMT):
    with get_engine().connect() as conn:
        return invoices.for_order(conn, c.id, order_id, c.principal.dealer_id if c.principal.role == "dealer" else None)


@router.post("/orders/{order_id}/photos", status_code=201)
def delivery_photo(order_id: int, photo: UploadFile = File(...), c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        if not _own_order(conn, c, order_id)["status"].endswith("delivered"):
            raise HTTPException(409, "Record the delivery first, then add its photo.")
        return photos.add(conn, c.id, photo, at, c.principal.user_id, "real", order_id=order_id)


@router.post("/orders/{order_id}/failed")
def record_failed_delivery(order_id: int, body: FailedIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        fail(conn, c.id, _own_order(conn, c, order_id), body, at, c.principal.user_id, c.principal.role, "real")
        return _fetch_one_order(conn, c, order_id)


@router.post("/orders/{order_id}/close-rest")
def close_open_rest(order_id: int, body: RejectIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        close_rest(conn, c.id, _own_order(conn, c, order_id), body.reason, at, c.principal.user_id, c.principal.role, "real")
        return _fetch_one_order(conn, c, order_id)


@router.post("/orders/{order_id}/delivery-day")
def move_delivery_day(order_id: int, body: DayIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        delivering.move_day(conn, c.id, _own_order(conn, c, order_id), body.day, body.reason or None, at, c.principal.user_id, c.principal.role)
        return _fetch_one_order(conn, c, order_id)


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, body: RejectIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        delivering.cancel(conn, c.id, _own_order(conn, c, order_id), body.reason, at, c.principal.user_id, c.principal.role)
        return _fetch_one_order(conn, c, order_id)
