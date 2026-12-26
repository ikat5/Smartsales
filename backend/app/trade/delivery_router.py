"""Dealer delivery and returns endpoints (B5). Mounted under /trade by routers/trade.py."""
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AliasChoices, BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.clock import now, today
from app.db import get_engine
from app.security import CompanyCtx, assert_own_dealer, company_for
from app.shops.orders import add_order_event, answer
from app.trade.delivery import (
    ORDER_STATUSES,
    DeliveryLineInput,
    OrderLineSpec,
    allowed_return_reasons,
    validate_collected_amount,
    validate_delivery,
)

router = APIRouter(prefix="/dealer", tags=["trade"])
DEALER_OR_MGMT = Depends(company_for("company_user", "dealer"))


def _writable_dealer_or_mgmt(c: CompanyCtx = DEALER_OR_MGMT) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only. Ask an admin for your own company to add data.")
    return c


class DeliveryLineIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    product_id: int = Field(gt=0)
    delivered_qty: int | None = Field(default=None, ge=0, le=100_000)
    returned_qty: int = Field(default=0, ge=0, le=100_000)
    return_reason: str | None = Field(default=None, max_length=40)
    return_note: str | None = Field(default=None, max_length=500)


class AcceptLineIn(BaseModel):
    product_id: int = Field(gt=0)
    qty: int = Field(ge=0, le=100_000)


class AcceptIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lines: list[AcceptLineIn] = Field(default_factory=list, max_length=500)  # only the products with a smaller quantity
    reason: str | None = Field(default=None, max_length=500)


class RejectIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=500)


class DeliverIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lines: list[DeliveryLineIn] = Field(default_factory=list, max_length=500)
    collected_amount: Decimal | None = Field(
        default=None,
        ge=0,
        validation_alias=AliasChoices("collected_amount", "amount_collected"),
    )
    note: str | None = Field(default=None, max_length=500)


_ORDER_HEADER_SQL = """
    select o.id, o.order_no, o.order_day, o.delivery_day, o.status, o.dealer_id, o.salesman_id,
           sm.name as salesman_name, o.shop_id, s.name as shop_name, s.owner_name as shop_owner,
           s.phone as shop_phone, o.route_id, r.name as route_name, m.name as market_name,
           m.dealer_id as market_dealer_id, o.source_tag,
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
        text("""select ol.order_id, ol.product_id, p.sku, p.name as product_name, ol.qty, ol.unit_price, ol.delivered_qty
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
    return {"orders": orders, "return_reasons": list(allowed_return_reasons())}


@router.get("/orders/{order_id}")
def get_dealer_order(order_id: int, c: CompanyCtx = DEALER_OR_MGMT):
    with get_engine().connect() as conn:
        order = _fetch_one_order(conn, c, order_id)
    return {**order, "return_reasons": list(allowed_return_reasons())}


def _answer(order_id: int, c: CompanyCtx, at: datetime, accept: bool, wanted: dict[int, int] | None, reason: str | None):
    with get_engine().begin() as conn:
        row = conn.execute(text("""select o.id, o.status, o.source_tag, o.dealer_id, m.dealer_id market_dealer_id from orders o
                                   left join routes r on r.id = o.route_id left join markets m on m.id = r.market_id
                                   where o.id = :o and o.company_id = :c for update of o"""), {"o": order_id, "c": c.id}).mappings().first()
        if row is None or (c.principal.role == "dealer"
                           and not _dealer_owns_order(row["dealer_id"], row["market_dealer_id"], c.principal.dealer_id)):
            raise HTTPException(404, "Order not found.")
        answer(conn, c.id, dict(row), accept, wanted, reason, at, c.principal.user_id, c.principal.role)
        return _fetch_one_order(conn, c, order_id)


@router.post("/orders/{order_id}/accept")
def accept_order(order_id: int, body: AcceptIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    """Accept a shop's own order, whole or with smaller quantities. It then joins the delivery list."""
    return _answer(order_id, c, at, True, {x.product_id: x.qty for x in body.lines}, body.reason or None)


@router.post("/orders/{order_id}/reject")
def reject_order(order_id: int, body: RejectIn, c: CompanyCtx = Depends(_writable_dealer_or_mgmt), at: datetime = Depends(now)):
    return _answer(order_id, c, at, False, None, body.reason)


@router.post("/orders/{order_id}/deliver")
def record_delivery(
    order_id: int,
    body: DeliverIn,
    c: CompanyCtx = Depends(_writable_dealer_or_mgmt),
    at: datetime = Depends(now),
):
    reasons = allowed_return_reasons()
    with get_engine().begin() as conn:
        row = conn.execute(
            text("""select o.id, o.shop_id, o.dealer_id, o.status, m.dealer_id as market_dealer_id
                    from orders o
                    left join routes r on r.id = o.route_id and r.company_id = o.company_id
                    left join markets m on m.id = r.market_id and m.company_id = o.company_id
                    where o.id = :oid and o.company_id = :cid
                    for update of o"""),
            {"oid": order_id, "cid": c.id},
        ).mappings().first()
        if row is None:
            raise HTTPException(404, "Order not found.")
        if c.principal.role == "dealer" and not _dealer_owns_order(row["dealer_id"], row["market_dealer_id"], c.principal.dealer_id):
            raise HTTPException(404, "Order not found.")
        if row["status"] == "cancelled":
            raise HTTPException(409, "Cancelled orders cannot be delivered.")
        if row["status"] == "requested":
            raise HTTPException(409, "Accept this order before you record its delivery.")
        already = conn.execute(
            text("select 1 from deliveries where order_id = :oid and company_id = :cid"),
            {"oid": order_id, "cid": c.id},
        ).scalar()
        if already is not None or row["status"] in ("delivered", "part_delivered"):
            raise HTTPException(409, "Delivery already recorded for this order.")

        raw_lines = conn.execute(
            text("""select ol.product_id, ol.qty, ol.unit_price, p.name as product_name
                    from order_lines ol
                    join products p on p.id = ol.product_id and p.company_id = ol.company_id
                    where ol.order_id = :oid and ol.company_id = :cid
                    order by ol.product_id"""),
            {"oid": order_id, "cid": c.id},
        ).mappings().all()

        specs = [
            OrderLineSpec(
                product_id=r["product_id"],
                ordered_qty=int(r["qty"]),
                unit_price=r["unit_price"],
                product_name=r["product_name"],
            )
            for r in raw_lines
        ]
        inputs = [
            DeliveryLineInput(
                product_id=x.product_id,
                delivered_qty=x.delivered_qty,
                returned_qty=x.returned_qty,
                return_reason=x.return_reason,
                return_note=x.return_note,
            )
            for x in body.lines
        ]
        try:
            collected = validate_collected_amount(body.collected_amount)
            plan = validate_delivery(specs, inputs, reasons)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e

        try:
            conn.execute(
                text("""insert into deliveries (order_id, company_id, delivered_at, amount_collected, entered_by, source_tag)
                        values (:oid, :cid, :at, :amt, :uid, 'real')"""),
                {"oid": order_id, "cid": c.id, "at": at, "amt": collected, "uid": c.principal.user_id},
            )
        except IntegrityError as e:
            raise HTTPException(409, "Delivery already recorded for this order.") from e

        for line in plan.lines:
            conn.execute(
                text("""update order_lines set delivered_qty = :dq
                        where order_id = :oid and product_id = :pid and company_id = :cid"""),
                {"dq": line.delivered_qty, "oid": order_id, "pid": line.product_id, "cid": c.id},
            )

        if row["dealer_id"] is None and c.principal.dealer_id is not None:
            conn.execute(
                text("update orders set status = :st, dealer_id = :did where id = :oid and company_id = :cid"),
                {"st": plan.status, "did": c.principal.dealer_id, "oid": order_id, "cid": c.id},
            )
        else:
            conn.execute(
                text("update orders set status = :st where id = :oid and company_id = :cid"),
                {"st": plan.status, "oid": order_id, "cid": c.id},
            )

        add_order_event(conn, c.id, order_id, plan.status, at, c.principal.user_id, c.principal.role, "real", body.note)

        ret_day = today(at)
        for line in plan.lines:
            if line.returned_qty > 0:
                conn.execute(
                    text("""insert into returns (company_id, day, shop_id, product_id, qty, reason, note, order_id,
                                                 entered_by, entered_role, source_tag)
                            values (:cid, :day, :shop, :pid, :qty, :reason, :note, :oid, :uid, 'dealer', 'real')"""),
                    {
                        "cid": c.id,
                        "day": ret_day,
                        "shop": row["shop_id"],
                        "pid": line.product_id,
                        "qty": line.returned_qty,
                        "reason": line.return_reason,
                        "note": line.return_note,
                        "oid": order_id,
                        "uid": c.principal.user_id,
                    },
                )

        updated = _fetch_one_order(conn, c, order_id)
    return {**updated, "return_reasons": list(reasons)}
