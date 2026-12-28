"""The salesman's own past days, and orders for any shop of the dealer without a visit. Mounted under /field/sr."""
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.field.orders import Line, open_orders
from app.field.orders_api import QTY, _dealer, _tag, happened
from app.security import CompanyCtx, company_for
from app.shops import orders as shop_orders
from app.trade import missed_store
from app.trade.dues import balances

router = APIRouter(prefix="/sr", tags=["field"])
SR = Depends(company_for("sr"))
LOCAL = "at time zone 'Asia/Dhaka')::date"


class ShopLineIn(BaseModel):
    product_id: int
    qty: int = QTY


class ShopOrderIn(BaseModel):
    client_key: str = Field(min_length=8, max_length=64)
    confirmed_how: Literal["verbal", "phone"]
    lines: list[ShopLineIn] = Field(min_length=1, max_length=200)


@router.get("/shops")
def sr_shops(c: CompanyCtx = SR, at: datetime = Depends(now)):
    """Every shop of the salesman's dealer, to search in. Not only those of today's list."""
    with get_engine().connect() as conn:
        did = _dealer(conn, c, at)
        shops = shop_orders.dealer_shops(conn, c.id, did)
        owes = balances(conn, c.id, did, [s["id"] for s in shops]) if shops else {}
        return [{**s, "owed": (owes.get(s["id"]) or {}).get("owed")} for s in shops]


@router.get("/open-orders")
def sr_open_orders(c: CompanyCtx = SR, at: datetime = Depends(now)):
    """Every open order of the shops of the salesman's dealer, the newest first: also of shops that are not on today's list."""
    with get_engine().connect() as conn:
        shops = {s["id"]: s for s in shop_orders.dealer_shops(conn, c.id, _dealer(conn, c, at))}
        found = open_orders(conn, c.id, list(shops)) if shops else {}
    return sorted(({**o, "shop_id": i, "shop": shops[i]["name"], "market": shops[i]["market"]} for i, os in found.items() for o in os), key=lambda o: -o["id"])


@router.post("/shops/{shop_id}/orders", status_code=201)
def sr_order_for_shop(shop_id: int, body: ShopOrderIn, c: CompanyCtx = SR, at: datetime = Depends(happened)):
    """An order the shop gave without a visit. The dealer answers it like every other order; it is not a visit."""
    with get_engine().begin() as conn:
        did = _dealer(conn, c, at)
        if shop_id not in {s["id"] for s in shop_orders.dealer_shops(conn, c.id, did)}:
            raise HTTPException(404, "Shop not found.")
        oid = shop_orders.place(conn, c.id, shop_id, c.principal.user_id, body.client_key, [Line(x.product_id, x.qty) for x in body.lines], at, today(at), _tag(c),
                                channel="salesman", confirmed_how=body.confirmed_how, dealer_id=did, salesman_id=c.principal.salesman_id)
        return shop_orders.shop_orders(conn, c.id, shop_id, oid)[0]


@router.get("/history")
def sr_history(days: int = Query(14, ge=1, le=60), c: CompanyCtx = SR, at: datetime = Depends(now)):
    """One row for each of the last days, today last: shops planned and visited, orders taken, money taken. A day without work has zeros."""
    b = today(at)
    p = {"c": c.id, "s": c.principal.salesman_id, "a": b - timedelta(days=days - 1), "b": b}
    with get_engine().connect() as conn:
        rows = conn.execute(text(f"""select d::date as day,
            (select count(*) from sr_day_shops z where z.company_id = :c and z.salesman_id = :s and z.day = d::date) planned,
            coalesce(v.n, 0) visited, coalesce(o.n, 0) orders, coalesce(o.v, 0)::float8 sold, (coalesce(g.v, 0) + coalesce(t.v, 0))::float8 collected
          from generate_series(cast(:a as date), cast(:b as date), interval '1 day') d
          left join (select (visit_ts {LOCAL} as day, count(distinct shop_id) n from visits where company_id = :c and salesman_id = :s
                     and (visit_ts {LOCAL} between :a and :b group by 1) v on v.day = d::date
          left join (select o.order_day as day, count(distinct o.id) n, sum(l.qty * l.unit_price) v from orders o join order_lines l on l.order_id = o.id
                     where o.company_id = :c and o.salesman_id = :s and o.status <> 'cancelled' and o.order_day between :a and :b group by 1) o on o.day = d::date
          left join (select (at {LOCAL} as day, sum(paid) v from shop_ledger where company_id = :c and salesman_id = :s and (at {LOCAL} between :a and :b group by 1) g on g.day = d::date
          left join (select (at {LOCAL} as day, sum(amount_collected) v from delivery_trips where company_id = :c and salesman_id = :s and (at {LOCAL} between :a and :b group by 1) t on t.day = d::date
          order by 1"""), p).mappings()
        return {"days": [dict(r) for r in rows]}


@router.get("/history/{day}")
def sr_day(day: date, c: CompanyCtx = SR):
    """What the salesman did on one day: the shops with the time and the result, the orders with their goods, the missed shops."""
    sid = c.principal.salesman_id
    p = {"c": c.id, "s": sid, "day": day}
    with get_engine().connect() as conn:
        visits = conn.execute(text(f"""select v.id, v.shop_id, coalesce(s.name, s.ext_id) shop, v.visit_ts at, v.left_at, v.productive, v.outcome from visits v join shops s on s.id = v.shop_id
            where v.company_id = :c and v.salesman_id = :s and (v.visit_ts {LOCAL} = :day order by v.visit_ts, v.id"""), p).mappings().all()
        orders = conn.execute(text("""select o.id, o.order_no, o.shop_id, coalesce(s.name, s.ext_id) shop, o.status, o.visit_id is not null visited, coalesce(sum(l.qty * l.unit_price), 0)::float8 total,
            coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'qty', l.qty) order by p.name) filter (where l.order_id is not null), '[]') items
            from orders o join shops s on s.id = o.shop_id left join order_lines l on l.order_id = o.id left join products p on p.id = l.product_id
            where o.company_id = :c and o.salesman_id = :s and o.order_day = :day group by o.id, s.id order by o.id"""), p).mappings().all()
        missed = [{"id": s["shop_id"], "name": s["name"], "reason": s["miss_reason"]} for s in missed_store.stops_of(conn, c.id, sid, day) if missed_store.is_missed(s)]
    return {"day": day, "visits": [dict(r) for r in visits], "orders": [dict(r) for r in orders], "missed": missed}
