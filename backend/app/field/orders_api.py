"""SR order taking endpoints (C3). Mounted under /field by routers/field.py. Who, when, prices and the dealer are the server's."""
import secrets
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, File, Header, HTTPException, UploadFile
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field import orders
from app.field.attendance import need_start
from app.field.proof import Proof
from app.field.sr_day import sr_with_plan
from app.security import CompanyCtx, company_for
from app.trade import closing, dues, emergencies, handover, invoices, period, photos, refill, returned
from app.trade.delivering import DeliverIn, FailedIn, deliver, fail, open_lines, open_order
from app.trade.delivery import allowed_return_reasons

router = APIRouter(prefix="/sr", tags=["field"])
SR = Depends(company_for("sr"))
NEEDS_COMMENT = ("owner_away", "closed", "refused", "other")  # asked when the visit ends here; work that waited on a phone is never refused for it
QTY = Field(ge=1, le=100_000)  # pieces


class VisitIn(BaseModel):
    shop_id: int
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    accuracy: float | None = Field(None, ge=0, le=100_000)
    phone_at: AwareDatetime | None = None  # the phone's clock, only as evidence; the server's time counts
    mocked: bool = False


class LineIn(BaseModel):
    product_id: int
    qty: int = QTY
    refused: bool = False


class EndIn(BaseModel):
    lines: list[LineIn] = Field(default_factory=list, max_length=500)  # empty = "no order"
    cancel: bool = False  # the shop cancelled: every line is a failed push
    confirmed_how: Literal["verbal", "phone"] | None = None  # how the shop agreed; empty: nobody recorded it
    outcome: Literal["closed", "owner_away", "no_need", "no_money", "price", "due", "no_stock", "refused", "other"] | None = None  # why there is no order
    comment: str | None = Field(None, max_length=300)
    followup_day: date | None = None  # when to come back
    here: Proof | None = None  # where the phone was at the end


class OfflineVisitIn(EndIn):
    client_key: str = Field(min_length=8, max_length=64)
    shop_id: int
    visit_id: int | None = None  # the visit was opened with internet and lost it before the end
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    lasted_s: int = Field(0, ge=0, le=86_400)
    accuracy: float | None = Field(None, ge=0, le=100_000)
    phone_at: AwareDatetime | None = None
    mocked: bool = False


class ProblemIn(BaseModel):
    what: Literal["vehicle", "road", "accident", "other"]
    note: str | None = Field(None, max_length=500)
    client_key: str | None = Field(None, min_length=8, max_length=64)  # the same report sent again counts once


class ReturnIn(returned.ReturnIn):
    shop_id: int


class PaymentIn(dues.EntryIn):
    due_added: Literal[0] = 0  # only the dealer writes an older due


def _tag(c: CompanyCtx) -> str:
    return "simulated" if c.is_demo else "real"


def _started(conn, c: CompanyCtx, at: datetime, then: datetime) -> None:
    """Goods and money at a shop need Start work. What was done without internet (`then` is earlier) is taken: it happened."""
    if then == at:
        need_start(conn, c.id, c.principal.salesman_id, today(at))


def _today_shop(conn, c: CompanyCtx, shop_id: int, at: datetime) -> dict:
    """Today's market; 403 when the shop is not on today's list."""
    sid, day = c.principal.salesman_id, today(at)
    market = orders._market_or_409(conn, c.id, sid, day)
    orders._shop_on_market(conn, c.id, market["id"], shop_id, sid, day)
    return market


def happened(x_ago_seconds: int = Header(0, ge=0), at: datetime = Depends(now)) -> datetime:
    """When work without internet was done: the server's time less the seconds the phone kept it. A phone's own clock is never used.
    It decides which day's list counts, and the times of a visit. Money and goods are booked when they arrive here."""
    most = int(get_erp_config()["offline_max_h"].value)
    if x_ago_seconds > most * 3600:
        raise HTTPException(422, f"This was kept on the phone for more than {most} hours. Tell your dealer, who can write it down.")
    return at - timedelta(seconds=x_ago_seconds)


@router.get("/routes")
def sr_routes(c: CompanyCtx = Depends(sr_with_plan), at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return orders.day_plan(conn, c.id, c.principal.salesman_id, today(at))


@router.get("/products")
def sr_products(c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        market = orders.today_market(conn, c.id, c.principal.salesman_id, today(at)) or {}
        return orders.priced_products(conn, c.id, today(at), market.get("dealer_id"))


@router.post("/visits")
def sr_open_visit(body: VisitIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        _today_shop(conn, c, body.shop_id, at)
        need_start(conn, c.id, c.principal.salesman_id, today(at), going_on=True)
        return orders.open_visit(conn, c.id, c.principal.salesman_id, body.shop_id, body.lon, body.lat, at, today(at), _tag(c),
                                 Proof(accuracy=body.accuracy, phone_at=body.phone_at, mocked=body.mocked))


@router.post("/visits/{visit_id}/end")
def sr_end_visit(visit_id: int, body: EndIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    lines = [orders.Line(x.product_id, x.qty, x.refused) for x in body.lines]
    if body.outcome in NEEDS_COMMENT and not (body.comment or "").strip():
        raise HTTPException(422, "Write a short comment: what did you see?")
    with get_engine().begin() as conn:
        return orders.end_visit(conn, c.id, c.principal.salesman_id, visit_id, lines, body.cancel, at, today(at), _tag(c), c.principal.user_id,
                                body.confirmed_how, outcome=body.outcome, followup_day=body.followup_day, proof=body.here, comment=body.comment)


@router.post("/offline-visit")
def sr_offline_visit(body: OfflineVisitIn, c: CompanyCtx = SR, ended: datetime = Depends(happened), at: datetime = Depends(now)):
    """A whole visit in one request, sent when the internet is back. Sending it again changes nothing."""
    lines = [orders.Line(x.product_id, x.qty, x.refused) for x in body.lines]
    with get_engine().begin() as conn:
        return orders.offline_visit(conn, c.id, c.principal.salesman_id, body.client_key, body.shop_id, body.visit_id, (body.lon, body.lat), lines,
                                    body.cancel, ended - timedelta(seconds=body.lasted_s), ended, today(at), _tag(c), c.principal.user_id, body.confirmed_how,
                                    body.outcome, body.followup_day, Proof(accuracy=body.accuracy, phone_at=body.phone_at, mocked=body.mocked), body.here,
                                    body.comment)


@router.post("/problem", status_code=201)
def sr_problem(body: ProblemIn, c: CompanyCtx = SR, at: datetime = Depends(happened), sent: datetime = Depends(now)):
    """The short report of an older app, also one that still waits on a phone. It becomes an emergency like the others."""
    key = body.client_key or f"old-{secrets.token_hex(12)}"
    with get_engine().begin() as conn:
        emergencies.report(conn, c.id, c.principal.salesman_id, emergencies.ReportIn(type=body.what, note=body.note, client_key=key), at, sent, c.principal.user_id, _tag(c))
    return {"ok": True}


@router.post("/returns")
def sr_return(body: ReturnIn, c: CompanyCtx = SR, at: datetime = Depends(now), then: datetime = Depends(happened)):
    with get_engine().begin() as conn:
        market = _today_shop(conn, c, body.shop_id, then)
        _started(conn, c, at, then)
        i = returned.ask(conn, c.id, market["dealer_id"], body.shop_id, body, today(at), c.principal.user_id, "sr", _tag(c))
        if body.collected and market["dealer_id"]:
            returned.collect(conn, c.id, market["dealer_id"], c.principal.salesman_id, i, at, c.principal.user_id)
        return {"id": i}


@router.get("/shops/{shop_id}/returns")
def sr_returns_to_collect(shop_id: int, c: CompanyCtx = SR, at: datetime = Depends(now)):
    """Returns this shop asked for that nobody collected yet."""
    with get_engine().connect() as conn:
        did = _today_shop(conn, c, shop_id, at)["dealer_id"]
        return returned.to_collect(conn, c.id, did, shop_id) if did else []


@router.post("/returns/{return_id}/collect")
def sr_collect_return(return_id: int, c: CompanyCtx = SR, at: datetime = Depends(now), then: datetime = Depends(happened)):
    with get_engine().begin() as conn:
        shop = conn.execute(text("select shop_id from returns where id = :i and company_id = :c"), {"i": return_id, "c": c.id}).scalar()
        if shop is None:
            raise HTTPException(404, "Return not found.")
        did = _today_shop(conn, c, shop, then)["dealer_id"]
        _started(conn, c, at, then)
        returned.collect(conn, c.id, did, c.principal.salesman_id, return_id, at, c.principal.user_id)
    return {"ok": True}


@router.post("/shops/{shop_id}/payment")
def sr_payment(shop_id: int, body: PaymentIn, c: CompanyCtx = SR, at: datetime = Depends(now), then: datetime = Depends(happened)):
    """Money the salesman took at a shop, or the day the shop promises to pay. The dealer comes from today's market."""
    sid, day = c.principal.salesman_id, today(at)
    with get_engine().begin() as conn:
        market = _today_shop(conn, c, shop_id, then)
        _started(conn, c, at, then)
        if market["dealer_id"] is None:
            raise HTTPException(409, f"{market['name']} has no dealer yet, so nobody can receive the money. Ask your manager to set one.")
        return dues.add_entry(conn, c.id, market["dealer_id"], shop_id, body, day, at, c.principal.user_id, "sr", _tag(c), sid)


# ---------- deliveries by the salesman ----------
def _today_order(conn, c: CompanyCtx, order_id: int, at: datetime) -> dict:
    o = open_order(conn, c.id, order_id)
    if o is None:
        raise HTTPException(404, "Order not found.")
    if _today_shop(conn, c, o["shop_id"], at)["dealer_id"] != o["dealer_id"]:
        raise HTTPException(404, "Order not found.")
    return o


@router.get("/orders/{order_id}")
def sr_order(order_id: int, c: CompanyCtx = SR, at: datetime = Depends(now)):
    """An order the salesman brings: what is still to deliver, line by line."""
    with get_engine().begin() as conn:
        o = _today_order(conn, c, order_id, at)
        shop = conn.execute(text("select coalesce(name, ext_id) from shops where id = :s"), {"s": o["shop_id"]}).scalar()
        return {"id": o["id"], "order_no": o["order_no"], "shop": shop, "status": o["status"], "rest_open": o["rest_open"], "return_reasons": list(allowed_return_reasons()),
                "lines": open_lines(conn, c.id, order_id)}


@router.post("/orders/{order_id}/deliver")
def sr_deliver(order_id: int, body: DeliverIn, c: CompanyCtx = SR, at: datetime = Depends(now), then: datetime = Depends(happened)):
    with get_engine().begin() as conn:
        order = _today_order(conn, c, order_id, then)
        _started(conn, c, at, then)
        deliver(conn, c.id, order, body, at, c.principal.user_id, "sr", _tag(c), salesman_id=c.principal.salesman_id)
    return {"ok": True}


@router.post("/orders/{order_id}/failed")
def sr_failed(order_id: int, body: FailedIn, c: CompanyCtx = SR, at: datetime = Depends(now), then: datetime = Depends(happened)):
    with get_engine().begin() as conn:
        order = _today_order(conn, c, order_id, then)
        _started(conn, c, at, then)
        fail(conn, c.id, order, body, at, c.principal.user_id, "sr", _tag(c), salesman_id=c.principal.salesman_id)
    return {"ok": True}


@router.get("/orders/{order_id}/invoices")
def sr_invoices(order_id: int, c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        shop = conn.execute(text("select shop_id from orders where id = :o and company_id = :c"), {"o": order_id, "c": c.id}).scalar()
        if shop is None:
            raise HTTPException(404, "Order not found.")
        return invoices.for_order(conn, c.id, order_id, _today_shop(conn, c, shop, at)["dealer_id"])


@router.post("/orders/{order_id}/photos", status_code=201)
def sr_delivery_photo(order_id: int, photo: UploadFile = File(...), c: CompanyCtx = SR, at: datetime = Depends(now)):
    """Proof of a delivery: only by the salesman who brought the goods."""
    with get_engine().begin() as conn:
        if not conn.execute(text("select 1 from delivery_trips where order_id = :o and company_id = :c and salesman_id = :s limit 1"),
                            {"o": order_id, "c": c.id, "s": c.principal.salesman_id}).scalar():
            raise HTTPException(404, "You did not deliver this order.")
        return photos.add(conn, c.id, photo, at, c.principal.user_id, _tag(c), order_id=order_id)


@router.post("/returns/{return_id}/photos", status_code=201)
def sr_return_photo(return_id: int, photo: UploadFile = File(...), c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        if not conn.execute(text("select 1 from returns where id = :r and company_id = :c and entered_by = :u"),
                            {"r": return_id, "c": c.id, "u": c.principal.user_id}).scalar():
            raise HTTPException(404, "Return not found.")
        return photos.add(conn, c.id, photo, at, c.principal.user_id, _tag(c), return_id=return_id)


@router.get("/shops/{shop_id}/refill")
def sr_refill(shop_id: int, c: CompanyCtx = SR, at: datetime = Depends(now)):
    """What this shop may need, from what it received before. A suggestion."""
    with get_engine().connect() as conn:
        _today_shop(conn, c, shop_id, at)
        return refill.for_shop(conn, c.id, shop_id, today(at))


@router.get("/month")
def sr_month(c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return period.salesman_month(conn, c.id, c.principal.salesman_id, today(at))


# ---------- the end of the day ----------
def _dealer(conn, c: CompanyCtx, at: datetime) -> int:
    """The salesman's own dealer, else the dealer of today's market."""
    did = conn.execute(text("select dealer_id from salesmen where id = :s and company_id = :c"), {"s": c.principal.salesman_id, "c": c.id}).scalar()
    did = did or (orders.today_market(conn, c.id, c.principal.salesman_id, today(at)) or {}).get("dealer_id")
    if did is None:
        raise HTTPException(409, "You have no dealer yet, so there is nobody to hand over to. Ask your manager to set one.")
    return did


@router.get("/closing")
def sr_closing(c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return closing.mine(conn, c.id, c.principal.salesman_id, _dealer(conn, c, at), at)


@router.get("/morning")
def sr_morning(c: CompanyCtx = SR, at: datetime = Depends(now)):
    """Goods the dealer gave that the salesman has not counted yet."""
    with get_engine().connect() as conn:
        return handover.waiting(conn, c.id, _dealer(conn, c, at), c.principal.salesman_id)


@router.post("/morning/{handover_id}/confirm")
def sr_confirm_goods(handover_id: int, body: handover.CountedIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        did = _dealer(conn, c, at)
        handover.confirm(conn, c.id, did, c.principal.salesman_id, handover_id, body, at)
        return handover.waiting(conn, c.id, did, c.principal.salesman_id)


@router.post("/closing")
def sr_close(body: closing.CloseIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        did = _dealer(conn, c, at)
        closing.submit(conn, c.id, c.principal.salesman_id, did, body, today(at), at, _tag(c))
        return closing.mine(conn, c.id, c.principal.salesman_id, did, at)
