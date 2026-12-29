"""The dealer's daily work: today's page, stock, returns, day closings, shop accounts, orders by phone. Mounted under /trade."""
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.clock import now, today
from app.db import get_engine
from app.field.orders import Line
from app.security import CompanyCtx, company_for, normalize_phone
from app.shops import orders as shop_orders
from app.trade import closing, day_plan_store, dues, emergencies, messages, missed_store, performance, period, photos, receipts, returned, shop_accounts, stock
from app.trade.holidays import Calendar

router = APIRouter(prefix="/dealer", tags=["trade"])
DEALER = Depends(company_for("dealer"))


def _writer(c: CompanyCtx = DEALER) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only.")
    return c


WRITER = Depends(_writer)


class QtyIn(BaseModel):
    product_id: int
    qty: int = Field(ge=0, le=1_000_000)


class StockIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    kind: Literal["receive", "count", "issue", "take_back", "damage", "lost", "write_off"]
    lines: list[QtyIn] = Field(min_length=1, max_length=500)
    salesman_id: int | None = None
    note: str | None = Field(None, max_length=500)
    client_key: str = Field(min_length=8, max_length=64)


class NoteIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    note: str | None = Field(None, max_length=500)


class ReasonIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    note: str = Field(min_length=3, max_length=500)


class OrderLineIn(BaseModel):
    product_id: int = Field(gt=0)
    qty: int = Field(gt=0, le=10_000)


class PhoneOrderIn(BaseModel):
    client_key: str = Field(min_length=8, max_length=64)
    confirmed_how: Literal["verbal", "phone"]
    lines: list[OrderLineIn] = Field(min_length=1, max_length=200)
    later: bool = False


def my_shop(conn, c: CompanyCtx, shop_id: int) -> None:
    """404 unless the shop is on this dealer's routes, or still has an account with the dealer."""
    did = c.principal.dealer_id
    if not conn.execute(text("""select 1 from route_shops rs join routes r on r.id = rs.route_id join markets k on k.id = r.market_id
            where rs.company_id = :c and rs.shop_id = :s and k.dealer_id = :d limit 1"""), {"c": c.id, "s": shop_id, "d": did}).scalar() \
            and shop_id not in dues.balances(conn, c.id, did, [shop_id]):
        raise HTTPException(404, "Shop not found.")


@router.get("/today")
def dealer_today(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    """The numbers the dealer needs first, each with the page that answers it."""
    did, day = c.principal.dealer_id, today(at)
    p = {"c": c.id, "d": did, "day": day, "next": day + timedelta(days=1)}
    with get_engine().begin() as conn:
        if not c.is_demo:
            missed_store.roll(conn, c.id, did, at)
        o = conn.execute(text("""select count(*) filter (where status = 'requested') waiting,
              count(*) filter (where (status = 'placed' or rest_open) and delivery_day = :day) today,
              count(*) filter (where (status = 'placed' or rest_open) and delivery_day < :day) late from (
            select o.status, o.rest_open, o.delivery_day from orders o left join routes r on r.id = o.route_id left join markets k on k.id = r.market_id
            where o.company_id = :c and coalesce(o.dealer_id, k.dealer_id) = :d and (o.status in ('requested', 'placed') or o.rest_open)) x"""), p).mappings().one()
        men = conn.execute(text("""select m.id, coalesce(m.name, m.ext_id) as name, k.name market, t.checked_in_at,
              exists (select 1 from alerts g where g.salesman_id = m.id and g.day = :day and g.kind = 'work_ended' and g.detail->>'resumed_at' is null) ended,
              (select count(*) from sr_day_shops z where z.salesman_id = m.id and z.day = :day) shops,
              (select count(distinct v.shop_id) from visits v where v.company_id = :c and v.salesman_id = m.id
                 and (v.visit_ts at time zone 'Asia/Dhaka')::date = :day) visited
            from salesmen m left join sr_assignments a on a.salesman_id = m.id and a.day = :day left join markets k on k.id = a.market_id
            left join attendance t on t.salesman_id = m.id and t.day = :day where m.company_id = :c and m.dealer_id = :d order by m.name, m.id"""), p).mappings().all()
        owing = [r for r in dues.balances(conn, c.id, did).values() if r["owed"] > 0]
        due = [r for r in owing if r["promised_day"] and r["promised_day"] <= day]
        goods = stock.view(conn, c.id, did, at)
        problems = conn.execute(text("""select coalesce(m.name, m.ext_id) as salesman, m.phone, g.ts, g.detail->>'what' what, g.detail->>'note' note, (g.detail->>'emergency')::bigint id from alerts g
            join salesmen m on m.id = g.salesman_id where g.company_id = :c and m.dealer_id = :d and g.day = :day and g.kind = 'problem_report'
            order by g.id desc"""), p).mappings().all()
        urgent = [r for r in emergencies.listing(conn, c.id, did)["rows"] if r["status"] != "resolved"]
        holiday = Calendar(conn, c.id, did).dealer(day)
        n = conn.execute(text("""select (select count(*) from returns where company_id = :c and dealer_id = :d and status = 'requested') returns,
            (select count(*) from sr_closings where company_id = :c and dealer_id = :d and accepted_at is null) closings,
            (select count(*) from shop_applications where company_id = :c and dealer_id = :d and status in ('pending', 'visited')) shops,
            (select count(*) from shop_messages where company_id = :c and dealer_id = :d and status = 'open') messages,
            (select count(*) from handovers h where h.company_id = :c and h.dealer_id = :d and h.confirmed_at is not null and h.settled_at is null
               and exists (select 1 from jsonb_array_elements(h.lines) x where x->>'qty' <> x->>'counted')) morning,
            (select confirmed_by is not null from dealer_day_plans where dealer_id = :d and day = :next) planned,
            exists (select 1 from dealer_day_plans where dealer_id = :d and day = :day) assigned, (select point is not null from dealers where id = :d) office"""), p).mappings().one()
        doubts = conn.execute(text("""select count(*) from visits v join salesmen m on m.id = v.salesman_id where v.company_id = :c and m.dealer_id = :d and v.verdict <> 'verified'
            and v.decision is null and v.visit_ts > :since"""), p | {"since": at - timedelta(days=14)}).scalar()
        sold = conn.execute(text("""select coalesce(sum(l.qty * l.unit_price) filter (where o.order_day = :day), 0) today,
                coalesce(sum(l.qty * l.unit_price) filter (where o.order_day = cast(:day as date) - 7), 0) week_ago
            from orders o join order_lines l on l.order_id = o.id where o.company_id = :c and o.dealer_id = :d and o.status <> 'cancelled' and o.order_day in (:day, cast(:day as date) - 7)"""), p).mappings().one()
        by_day = conn.execute(text("""select g.d::date as day, coalesce(sum(l.qty * l.unit_price), 0) amount from generate_series(cast(:day as date) - 13, cast(:day as date), '1 day') g(d)
            left join orders o on o.company_id = :c and o.dealer_id = :d and o.status <> 'cancelled' and o.order_day = g.d::date left join order_lines l on l.order_id = o.id group by 1 order by 1"""), p).mappings().all()
        missed = missed_store.asks(conn, c.id, did)
        arrived = len(receipts.waiting(conn, c.id, did, day))
    return {"day": day, "orders": dict(o), "salesmen": [dict(m) for m in men], "problems": [dict(x) for x in problems], "emergencies": urgent, "holiday": holiday,
            "money": {"owed": round(sum(r["owed"] for r in owing), 2), "due": round(sum(r["owed"] for r in due), 2), "due_shops": len(due)},
            "stock": {"tracked": goods["tracked"], "low": [x["name"] for x in goods["products"] if x["low"]] if goods["tracked"] else []},
            "returns": n["returns"], "closings": n["closings"], "new_shops": n["shops"], "messages": n["messages"], "morning": n["morning"], "receipts": arrived, "plan_saved": bool(n["planned"]),
            "asks": missed, "doubtful": doubts, "sales": {"today": float(sold["today"]), "week_ago": float(sold["week_ago"]), "days": [float(x["amount"]) for x in by_day]},
            "assigned_today": n["assigned"], "office": bool(n["office"]), "plan_auto_at": day_plan_store.auto_at(day + timedelta(days=1)) if day_plan_store.by_itself() else None}


# ---------- stock ----------
@router.get("/stock")
def dealer_stock(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return stock.view(conn, c.id, c.principal.dealer_id, at)


@router.get("/stock/history")
def stock_history(product_id: int | None = Query(None), c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return stock.history(conn, c.id, c.principal.dealer_id, product_id)


@router.post("/stock")
def enter_stock(body: StockIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    lines = {x.product_id: x.qty for x in body.lines}
    if len(lines) != len(body.lines):
        raise HTTPException(422, "Give each product once.")
    with get_engine().begin() as conn:
        stock.enter(conn, c.id, c.principal.dealer_id, body.kind, lines, body.salesman_id, body.note, body.client_key, at, c.principal.user_id, "dealer", "real")
        return stock.view(conn, c.id, c.principal.dealer_id, at)


# ---------- returns ----------
@router.get("/returns")
def list_returns(c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return returned.for_dealer(conn, c.id, c.principal.dealer_id)


@router.post("/returns/{return_id}/decide")
def decide_return(return_id: int, body: returned.DecideIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        returned.decide(conn, c.id, c.principal.dealer_id, return_id, body, today(at), at, c.principal.user_id, "dealer")
        return returned.for_dealer(conn, c.id, c.principal.dealer_id)


# ---------- day closings ----------
@router.get("/closings")
def list_closings(c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return closing.for_dealer(conn, c.id, c.principal.dealer_id)


@router.post("/closings/{closing_id}/accept")
def accept_closing(closing_id: int, body: NoteIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        closing.accept(conn, c.id, c.principal.dealer_id, closing_id, body.note, today(at), at, c.principal.user_id, "dealer")
        return closing.for_dealer(conn, c.id, c.principal.dealer_id)


# ---------- one shop: its account, and an order by phone ----------
@router.get("/shops/{shop_id}/account")
def shop_account(shop_id: int, c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        my_shop(conn, c, shop_id)
        r = conn.execute(text("select coalesce(name, ext_id) as name, phone, owner_name, closed from shops where id = :s"), {"s": shop_id}).mappings().one()
        return {"id": shop_id, **r, **dues.account(conn, c.id, c.principal.dealer_id, shop_id)}


@router.post("/ledger/{entry_id}/reverse")
def reverse_entry(entry_id: int, body: ReasonIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        return dues.reverse(conn, c.id, c.principal.dealer_id, entry_id, body.note, today(at), at, c.principal.user_id, "dealer")


@router.get("/shops")
def my_shops(c: CompanyCtx = DEALER):
    """The shops of the dealer's markets, to pick one."""
    with get_engine().connect() as conn:
        return shop_orders.dealer_shops(conn, c.id, c.principal.dealer_id)


@router.get("/products")
def order_products(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return shop_orders.catalog(conn, c.id, today(at), c.principal.dealer_id)


@router.post("/shops/{shop_id}/orders", status_code=201)
def order_by_phone(shop_id: int, body: PhoneOrderIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    """An order the dealer writes down for a shop. It needs no second answer from the dealer."""
    lines = [Line(x.product_id, x.qty) for x in body.lines]
    with get_engine().begin() as conn:
        my_shop(conn, c, shop_id)
        oid = shop_orders.place(conn, c.id, shop_id, c.principal.user_id, body.client_key, lines, at, today(at), "real", channel="dealer",
                                confirmed_how=body.confirmed_how, dealer_id=c.principal.dealer_id, later=body.later)
        return shop_orders.shop_orders(conn, c.id, shop_id, oid)[0]


def _span(date_from: date | None = None, date_to: date | None = None, day: date = Depends(today)) -> tuple[date, date]:
    """This month until today unless days are given; at most three months."""
    b = date_to or day
    a = date_from or b.replace(day=1)
    if not 0 <= (b - a).days <= 92:
        raise HTTPException(422, "Choose a first day before the last day, at most three months apart.")
    return a, b


@router.get("/performance")
def salesmen_performance(span: tuple[date, date] = Depends(_span), day: date = Depends(today), c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return performance.of_dealer(conn, c.id, c.principal.dealer_id, *span, day)


@router.get("/shop-accounts")
def shop_accounts_list(c: CompanyCtx = DEALER):
    """Every shop of the dealer with its orders, goods, money and next days."""
    with get_engine().connect() as conn:
        return shop_accounts.shops(conn, c.id, c.principal.dealer_id)


@router.get("/shops/{shop_id}/history")
def shop_history(shop_id: int, c: CompanyCtx = DEALER):
    """The numbers of one shop, its orders, its returns, and who had it on the list."""
    did = c.principal.dealer_id
    with get_engine().connect() as conn:
        my_shop(conn, c, shop_id)
        own = set(conn.execute(text("select id from orders where company_id = :c and shop_id = :s and dealer_id = :d"), {"c": c.id, "s": shop_id, "d": did}).scalars())
        return {"shop": next(iter(shop_accounts.shops(conn, c.id, did, shop_id)), None), "orders": [o for o in shop_orders.shop_orders(conn, c.id, shop_id) if o["id"] in own],
                "returns": [r for r in returned.for_shop(conn, c.id, shop_id) if r["dealer_id"] == did], "assignments": shop_accounts.assignments(conn, c.id, did, shop_id)}


@router.get("/cash-book")
def cash_book(span: tuple[date, date] = Depends(_span), c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return shop_accounts.cash_book(conn, c.id, c.principal.dealer_id, *span, at)


@router.get("/months")
def month_by_month(day: date = Depends(today), c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return shop_accounts.months(conn, c.id, c.principal.dealer_id, day)


class EndDayIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    day: date
    reason: str = Field(min_length=3, max_length=300)


@router.post("/salesmen/{salesman_id}/end-day")
def end_day(salesman_id: int, body: EndDayIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    """The exception: a day ends although nothing was handed in. The reason stays in the log; goods and money stay with the salesman in the books."""
    with get_engine().begin() as conn:
        closing.end_by_dealer(conn, c.id, c.principal.dealer_id, salesman_id, body.day, body.reason, today(at), at, c.principal.user_id)
    return {"ok": True}


# ---------- goods from the company ----------
@router.get("/receipts")
def goods_to_receive(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return receipts.waiting(conn, c.id, c.principal.dealer_id, today(at))


@router.post("/receipts/{day}")
def receive_goods(day: date, body: receipts.ReceiveIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        receipts.receive(conn, c.id, c.principal.dealer_id, day, body, at, c.principal.user_id, "real")
        return receipts.waiting(conn, c.id, c.principal.dealer_id, today(at))


@router.post("/receipts/{day}/photos", status_code=201)
def receipt_photo(day: date, photo: UploadFile = File(...), c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    """A photo of damaged goods, after the count of that day is saved."""
    with get_engine().begin() as conn:
        i = conn.execute(text("select id from lifting_receipts where day = :day and company_id = :c and dealer_id = :d"), {"day": day, "c": c.id, "d": c.principal.dealer_id}).scalar()
        if i is None:
            raise HTTPException(404, "Save the count of this day first.")
        return photos.add(conn, c.id, photo, at, c.principal.user_id, "real", receipt_id=i)


# ---------- what shops say about money ----------
@router.get("/messages")
def list_messages(c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return messages.for_dealer(conn, c.id, c.principal.dealer_id)


@router.post("/messages/{message_id}/answer")
def answer_message(message_id: int, body: messages.AnswerIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        messages.answer(conn, c.id, c.principal.dealer_id, message_id, body, today(at), at, c.principal.user_id)
        return messages.for_dealer(conn, c.id, c.principal.dealer_id)


# ---------- the shop's data the dealer keeps ----------
class ShopSettingsIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    owner_name: str | None = Field(None, max_length=200)
    phone: Annotated[str, AfterValidator(normalize_phone)] | None = None
    credit_limit: Decimal | None = Field(None, ge=0, le=100_000_000, decimal_places=2)
    closed: Literal["temporary", "permanent"] | None = None


@router.put("/shops/{shop_id}/settings")
def shop_settings(shop_id: int, body: ShopSettingsIn, c: CompanyCtx = WRITER):
    """A closed shop gets no visits and no orders; its history and its due stay."""
    try:
        with get_engine().begin() as conn:
            my_shop(conn, c, shop_id)
            conn.execute(text("""update shops set owner_name = :o, phone = :p, credit_limit = :l, closed = :x where id = :s and company_id = :c"""),
                         {"o": body.owner_name or None, "p": body.phone, "l": body.credit_limit, "x": body.closed, "s": shop_id, "c": c.id})
    except IntegrityError as e:
        raise HTTPException(409, "Another shop already has this mobile number.") from e
    return body


# ---------- numbers over a period, proof photos ----------
@router.get("/period")
def period_report(date_from: date | None = None, date_to: date | None = None, product_id: int | None = None, salesman_id: int | None = None, shop_id: int | None = None, market_id: int | None = None, c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    """This month by default, so a new month starts at zero."""
    b = date_to or today(at)
    a = date_from or b.replace(day=1)
    if not 0 <= (b - a).days <= 366:
        raise HTTPException(422, "Choose a first day before the last day, at most one year apart.")
    with get_engine().connect() as conn:
        return period.dealer(conn, c.id, c.principal.dealer_id, a, b, product_id, salesman_id, shop_id, market_id)


@router.post("/returns/{return_id}/photos", status_code=201)
def return_photo(return_id: int, photo: UploadFile = File(...), c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        if not conn.execute(text("select 1 from returns where id = :r and company_id = :c and dealer_id = :d"), {"r": return_id, "c": c.id, "d": c.principal.dealer_id}).scalar():
            raise HTTPException(404, "Return not found.")
        return photos.add(conn, c.id, photo, at, c.principal.user_id, "real", return_id=return_id)


@router.get("/photos/{photo_id}")
def proof_photo(photo_id: int, c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        data, kind = photos.load(conn, c.id, photo_id, dealer_id=c.principal.dealer_id)
    return Response(data, media_type=kind, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"})
