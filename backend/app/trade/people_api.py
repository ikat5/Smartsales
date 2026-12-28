"""The company removes a dealer, a salesman, a shop or a shop's request: the login goes, and they leave every list and plan.
Orders, money, stock and visits are history and stay."""
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.security import CompanyCtx, clear_auth_cache, company_for, writable_company
from app.shops import store
from app.shops.orders import add_order_event
from app.trade import dealers, dues
from app.trade.change_log import log_change
from app.trade.delivering import close_rest

router = APIRouter(prefix="/people", tags=["trade"])
Kind = Literal["dealer", "salesman", "shop", "request"]
FIND = {
    "dealer": "select id, name from dealers where id = :i and company_id = :c and removed_at is null",
    "salesman": "select id, coalesce(name, ext_id) as name from salesmen where id = :i and company_id = :c and removed_at is null",
    "shop": "select id, coalesce(name, ext_id) as name from shops where id = :i and company_id = :c and removed_at is null",
    "request": "select id, shop_name as name from shop_applications where id = :i and company_id = :c and shop_id is null and status <> 'approved'",
}
LOGINS = {"dealer": "dealer_id = :i", "salesman": "salesman_id = :i", "shop": "shop_id = :i", "request": "id = (select user_id from shop_applications where id = :i)"}
OPEN = "company_id = :c and (status in ('requested', 'placed') or rest_open) and "
OPEN_OF = {"dealer": "dealer_id = :i", "shop": "shop_id = :i"}  # the orders of a salesman go on: the shop and the dealer are still there


def _find(conn, c: CompanyCtx, kind: str, i: int, lock: bool = False) -> str:
    r = conn.execute(text(FIND[kind] + (" for update" if lock else "")), {"i": i, "c": c.id}).first()
    if r is None:
        raise HTTPException(404, f"{kind.capitalize()} not found.")
    return r.name


def _n(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def _effects(conn, cid, kind: str, i: int) -> list[str]:
    """What the removal changes, in words for the person who confirms it."""
    p = {"i": i, "c": cid}

    def count(sql: str) -> int:
        return conn.execute(text(f"select count(*) from {sql}"), p).scalar()
    out = []
    if n := count(f"users where company_id = :c and {LOGINS[kind]}"):
        out.append("The login stops working at once." if n == 1 else f"{n} logins stop working at once.")
    if kind in OPEN_OF and (n := count(f"orders where {OPEN}{OPEN_OF[kind]}")):
        out.append(f"{_n(n, 'open order is', 'open orders are')} cancelled.")
    if kind == "dealer":
        men, markets = count("salesmen where company_id = :c and dealer_id = :i"), count("markets where company_id = :c and dealer_id = :i")
        if men or markets:
            out.append(f"{_n(men, 'salesman', 'salesmen')} and {_n(markets, 'market', 'markets')} have no dealer until you choose another one.")
    if kind == "salesman":
        out.append("Assigned routes from today on are taken back.")
    if kind == "shop":
        books = conn.execute(text("""select dealer_id from orders where company_id = :c and shop_id = :i and dealer_id is not null
            union select dealer_id from shop_ledger where company_id = :c and shop_id = :i"""), p).scalars().all()
        owed = sum((dues.balances(conn, cid, d, [i]).get(i) or {}).get("owed") or 0 for d in books)
        if owed > 0:
            out.append(f"The shop still owes ৳{owed:,.2f}. That stays in the dealer's books.")
    if kind != "request":
        out.append("Past orders, money and visits stay in the reports.")
    return out


def _stop_orders(conn, c: CompanyCtx, kind: str, i: int, why: str, at: datetime) -> None:
    for o in conn.execute(text(f"select id, status, rest_open, source_tag from orders where {OPEN}{OPEN_OF[kind]} order by id for update"), {"c": c.id, "i": i}).mappings().all():
        if o["rest_open"]:
            close_rest(conn, c.id, dict(o), why, at, c.principal.user_id, "company_user", o["source_tag"])
        else:
            conn.execute(text("update orders set status = 'cancelled' where id = :o"), {"o": o["id"]})
            add_order_event(conn, c.id, o["id"], "cancelled", at, c.principal.user_id, "company_user", o["source_tag"], why)


def _refuse(conn, c: CompanyCtx, where: str, i: int, why: str, at: datetime) -> None:
    for a in conn.execute(text(f"select id, source_tag from shop_applications where company_id = :c and status <> 'rejected' and {where}"), {"c": c.id, "i": i}).mappings().all():
        conn.execute(text("update shop_applications set status = 'rejected' where id = :a"), {"a": a["id"]})
        store.add_event(conn, c.id, a["id"], "rejected", at, c.principal.user_id, "company_user", a["source_tag"], why)


def _detach(conn, c: CompanyCtx, kind: str, i: int, at: datetime) -> None:
    p = {"i": i, "c": c.id, "day": today(at), "at": at, "x": f" (removed {i})"}

    def run(*sqls: str) -> None:
        for sql in sqls:
            conn.execute(text(sql), p)
    if kind == "dealer":
        dealers.set_markets(conn, c.id, i, [], at, c.principal.user_id)
        run("update salesmen set dealer_id = null where company_id = :c and dealer_id = :i",
            "update shop_applications set dealer_id = null, market_id = null, salesman_id = null, status = 'pending' where company_id = :c and dealer_id = :i and status in ('pending', 'assigned', 'visited')",
            "update missed_shops set status = 'removed' where company_id = :c and dealer_id = :i and status in ('moving', 'ask')",
            # the code is free again for a new dealer
            "update dealers set removed_at = :at, active = false, code = left(code, 14) || :x where id = :i")
    elif kind == "salesman":
        # a day on which the work has started is history
        run("""delete from sr_day_shops z where z.company_id = :c and z.salesman_id = :i and z.day >= :day
               and not exists (select 1 from attendance t where t.salesman_id = z.salesman_id and t.day = z.day)""",
            """delete from sr_assignments z where z.company_id = :c and z.salesman_id = :i and z.day >= :day
               and not exists (select 1 from attendance t where t.salesman_id = z.salesman_id and t.day = z.day)""",
            "update shop_applications set salesman_id = null, due_day = null, status = 'pending' where company_id = :c and salesman_id = :i and status = 'assigned'",
            "update missed_shops set status = 'removed' where company_id = :c and :i in (salesman_id, to_salesman_id) and status in ('moving', 'ask')",
            "update salesmen set removed_at = :at, dealer_id = null, phone = null, ext_id = left(ext_id, 46) || :x where id = :i")
    elif kind == "shop":
        run("""delete from sr_day_shops z where z.company_id = :c and z.shop_id = :i and z.day >= :day and not exists (select 1 from visits v
               where v.salesman_id = z.salesman_id and v.shop_id = z.shop_id and (v.visit_ts at time zone 'Asia/Dhaka')::date = z.day)""",
            "delete from route_shops where company_id = :c and shop_id = :i",
            "update missed_shops set status = 'removed' where company_id = :c and shop_id = :i and status in ('moving', 'ask')",
            "update shops set removed_at = :at, closed = 'permanent', phone = null, ext_id = left(ext_id, 46) || :x where id = :i")
        _refuse(conn, c, "(shop_id = :i or claim_shop_id = :i)", i, "The company removed this shop.", at)
    else:
        _refuse(conn, c, "id = :i", i, "The company removed this request.", at)


@router.get("/shops")
def list_shops(c: CompanyCtx = Depends(company_for("company_user"))):
    """Every shop the company can remove, and the people who asked for a shop and have a login but no shop yet."""
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select * from (
            select 'shop' kind, s.id, coalesce(s.name, s.ext_id) as name, s.owner_name, s.phone, k.name market, d.name dealer, s.source_tag,
                   (select string_agg(coalesce(u.email, u.phone), ', ') from users u where u.shop_id = s.id and u.company_id = s.company_id) login
              from shops s left join lateral (select r.market_id from route_shops rs join routes r on r.id = rs.route_id where rs.shop_id = s.id order by r.id limit 1) w on true
              left join markets k on k.id = w.market_id left join dealers d on d.id = k.dealer_id where s.company_id = :c and s.removed_at is null
            union all select 'request', a.id, a.shop_name, a.owner_name, a.phone, k.name, d.name, a.source_tag, coalesce(u.email, u.phone)
              from shop_applications a join users u on u.id = a.user_id left join markets k on k.id = a.market_id left join dealers d on d.id = a.dealer_id
              where a.company_id = :c and a.shop_id is null) x order by lower(name), kind, id"""), {"c": c.id}).mappings().all()
    return [dict(r) for r in rows]


@router.get("/{kind}/{item_id}")
def what_goes(kind: Kind, item_id: int, c: CompanyCtx = Depends(company_for("company_user"))):
    with get_engine().connect() as conn:
        return {"name": _find(conn, c, kind, item_id), "effects": _effects(conn, c.id, kind, item_id)}


@router.delete("/{kind}/{item_id}", status_code=204)
def remove(kind: Kind, item_id: int, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        name, effects = _find(conn, c, kind, item_id, True), _effects(conn, c.id, kind, item_id)
        if kind in OPEN_OF:
            _stop_orders(conn, c, kind, item_id, f"The company removed this {kind}.", at)
        conn.execute(text(f"delete from users where company_id = :c and {LOGINS[kind]}"), {"c": c.id, "i": item_id})
        _detach(conn, c, kind, item_id, at)
        log_change(conn, c.id, at, c.principal.user_id, f"{kind}_removed", name, None, {"effects": effects})
    clear_auth_cache()
