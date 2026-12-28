"""The end of a salesman's day (FIELD-005): cash and goods in hand against what the books expect. The dealer counts and accepts.
The books run from the last accepted closing, so work after a closing falls into the next one."""
import json
from datetime import date, datetime, timezone
from decimal import Decimal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.trade import stock

LONG_AGO = datetime(2000, 1, 1, tzinfo=timezone.utc)


class CountIn(BaseModel):
    product_id: int
    qty: int = Field(ge=0, le=100_000)


class CloseIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    cash: Decimal = Field(ge=0, le=100_000_000, decimal_places=2)
    stock: list[CountIn] = Field(default_factory=list, max_length=500)
    note: str | None = Field(None, max_length=500)


def differences(expected: dict[int, int], counted: dict[int, int]) -> list[dict]:
    """One row per product that is expected or was found. A product that was not counted counts as 0 found."""
    return [{"product_id": p, "expected": expected.get(p, 0), "counted": counted.get(p, 0)} for p in sorted(expected.keys() | counted.keys())]


def _money(conn, cid, salesman_id: int, dealer_id: int, until: datetime) -> dict[str, Decimal]:
    """{method: amount} this salesman took since the last accepted closing: at deliveries, as payments, and cash that went over in an emergency."""
    since = conn.execute(text("select max(submitted_at) from sr_closings where salesman_id = :s and dealer_id = :d and accepted_at is not null"),
                         {"s": salesman_id, "d": dealer_id}).scalar() or LONG_AGO
    return dict(conn.execute(text("""select method, sum(amount) from (
            select g.method, g.paid amount from shop_ledger g where g.company_id = :c and g.dealer_id = :d and g.salesman_id = :s
              and g.paid <> 0 and g.at > :a and g.at <= :b
            union all select t.method, t.amount_collected from delivery_trips t join orders o on o.id = t.order_id
              where t.company_id = :c and o.dealer_id = :d and t.salesman_id = :s and t.amount_collected > 0 and t.at > :a and t.at <= :b
            union all select 'cash', case when e.to_salesman_id = :s then e.cash else -e.cash end from emergency_transfers e
              where e.company_id = :c and e.dealer_id = :d and :s in (e.from_salesman_id, e.to_salesman_id) and e.status = 'confirmed' and e.cash > 0 and e.answered_at > :a and e.answered_at <= :b) x
        group by method"""), {"c": cid, "d": dealer_id, "s": salesman_id, "a": since, "b": until}).all())


def _goods(conn, cid, dealer_id: int, salesman_id: int) -> dict[int, int]:
    return {p: q for (p, place, s), q in stock.on_hand(conn, cid, dealer_id).items() if place == "sr" and s == salesman_id}


def _show(conn, cid, r: dict) -> dict:
    n = stock.names(conn, cid, [x["product_id"] for x in r["stock"]])
    return {**r, "cash_expected": float(r["cash_expected"]), "cash_counted": float(r["cash_counted"]),
            "stock": [{**x, "name": n.get(x["product_id"], "?")} for x in r["stock"]]}


def mine(conn, cid, salesman_id: int, dealer_id: int, at: datetime) -> dict:
    """What the salesman should hand over now, and the closing that still waits for the dealer."""
    money, goods = _money(conn, cid, salesman_id, dealer_id, at), _goods(conn, cid, dealer_id, salesman_id)
    n = stock.names(conn, cid, goods)
    last = conn.execute(text("""select id, day, submitted_at, cash_expected, cash_counted, stock, note, accepted_at, dealer_note from sr_closings
        where salesman_id = :s and dealer_id = :d order by id desc limit 1"""), {"s": salesman_id, "d": dealer_id}).mappings().first()
    return {"cash": float(money.get("cash", 0)), "other": {k: float(v) for k, v in money.items() if k != "cash"},
            "stock": [{"product_id": p, "name": n[p], "qty": q} for p, q in sorted(goods.items(), key=lambda x: n[x[0]])],
            "last": last and _show(conn, cid, dict(last))}


def submit(conn, cid, salesman_id: int, dealer_id: int, b: CloseIn, day: date, at: datetime, tag: str) -> None:
    """Sending again before the dealer accepts replaces the first one."""
    stock.lock(conn, dealer_id)
    cash, goods = _money(conn, cid, salesman_id, dealer_id, at).get("cash", Decimal(0)), _goods(conn, cid, dealer_id, salesman_id)
    found = {x.product_id: x.qty for x in b.stock}
    if found.keys() - goods.keys() - stock.names(conn, cid, found).keys():
        raise HTTPException(422, "Unknown product: pick products from the list.")
    rows = differences(goods, found)
    if (b.cash != cash or any(x["expected"] != x["counted"] for x in rows)) and not b.note:
        raise HTTPException(422, "Cash or goods differ from the books. Write why.")
    conn.execute(text("""insert into sr_closings (company_id, salesman_id, dealer_id, day, submitted_at, cash_expected, cash_counted, stock, note, source_tag)
        values (:c, :s, :d, :day, :at, :e, :n, cast(:st as jsonb), :note, :t) on conflict (salesman_id) where accepted_at is null do update set
        dealer_id = excluded.dealer_id, day = excluded.day, submitted_at = excluded.submitted_at, cash_expected = excluded.cash_expected,
        cash_counted = excluded.cash_counted, stock = excluded.stock, note = excluded.note"""),
                 dict(c=cid, s=salesman_id, d=dealer_id, day=day, at=at, e=cash, n=b.cash, st=json.dumps(rows), note=b.note or None, t=tag))


def for_dealer(conn, cid, dealer_id: int) -> list[dict]:
    """Waiting ones first, then the last accepted ones."""
    return [_show(conn, cid, dict(r)) for r in conn.execute(text("""select z.id, z.day, z.salesman_id, coalesce(m.name, m.ext_id) as salesman, z.submitted_at,
        z.cash_expected, z.cash_counted, z.stock, z.note, z.accepted_at, z.dealer_note from sr_closings z join salesmen m on m.id = z.salesman_id
        where z.company_id = :c and z.dealer_id = :d order by z.accepted_at is not null, z.id desc limit 60"""), {"c": cid, "d": dealer_id}).mappings()]


def accept(conn, cid, dealer_id: int, closing_id: int, note: str | None, day: date, at: datetime, user_id, role: str) -> None:
    """The counted goods go back to the store, missing ones are booked as lost, and the counted cash enters the cash book."""
    stock.lock(conn, dealer_id)
    z = conn.execute(text("select * from sr_closings where id = :i and company_id = :c and dealer_id = :d for update"),
                     {"i": closing_id, "c": cid, "d": dealer_id}).mappings().first()
    if z is None:
        raise HTTPException(404, "Closing not found.")
    if z["accepted_at"]:
        raise HTTPException(409, "This closing is already accepted.")
    sid, p = z["salesman_id"], dict(at=at, user_id=user_id, role=role, tag=z["source_tag"], salesman_id=z["salesman_id"], note=f"closing {closing_id}")
    if _goods(conn, cid, dealer_id, sid) != {x["product_id"]: x["expected"] for x in z["stock"] if x["expected"]}:
        raise HTTPException(409, "The salesman's stock changed after this closing was sent. Ask the salesman to send it again.")
    rows = z["stock"]
    stock.move(conn, cid, dealer_id, "take_back", "sr", "dealer", {x["product_id"]: min(x["expected"], x["counted"]) for x in rows}, **p)
    stock.move(conn, cid, dealer_id, "lost", "sr", "lost", {x["product_id"]: max(x["expected"] - x["counted"], 0) for x in rows}, **p)
    stock.move(conn, cid, dealer_id, "count", "count", "dealer", {x["product_id"]: max(x["counted"] - x["expected"], 0) for x in rows}, **p)
    name = conn.execute(text("select coalesce(name, ext_id) from salesmen where id = :s"), {"s": sid}).scalar()
    if z["cash_counted"]:
        conn.execute(text("""insert into dealer_cash (company_id, day, dealer_id, cash_in, cash_out, note, kind, source_tag) values (:c, :day, :d, :a, 0, :n, 'closing', :t)"""),
                     dict(c=cid, day=day, d=dealer_id, a=z["cash_counted"], n=f"{name}, {z['day']}", t=z["source_tag"]))
    conn.execute(text("update sr_closings set accepted_at = :at, accepted_by = :u, dealer_note = :n where id = :i"),
                 {"at": at, "u": user_id, "n": note or None, "i": closing_id})
