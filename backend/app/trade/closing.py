"""The end of a salesman's day (FIELD-005): cash and goods in hand against what the books expect. The dealer counts and accepts.
The books run from the last accepted closing, so work after a closing falls into the next one."""
import json
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.clock import DHAKA
from app.field import attendance
from app.trade import amounts, missed_store, returned, stock
from app.trade.change_log import log_change

LONG_AGO = datetime(2000, 1, 1, tzinfo=timezone.utc)


class CountIn(BaseModel):
    product_id: int
    qty: int = Field(ge=0, le=100_000)


class MissIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    shop_id: int
    reason: Literal[missed_store.SALESMAN_REASONS]
    note: str | None = Field(None, max_length=300)


class CloseIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    cash: Decimal = Field(ge=0, le=100_000_000, decimal_places=2)
    stock: list[CountIn] = Field(default_factory=list, max_length=500)
    note: str | None = Field(None, max_length=500)
    reasons: list[MissIn] | None = Field(None, max_length=500)  # one for every missed shop; an older app sends none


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
    ids = [x["product_id"] for x in r["stock"]]
    n, price = stock.names(conn, cid, ids), dict(conn.execute(text("select id, ptr from products where company_id = :c and id = any(:i)"), {"c": cid, "i": ids}).all())
    return {**r, "cash_expected": float(r["cash_expected"]), "cash_counted": float(r["cash_counted"]),
            "stock": [{**x, "name": n.get(x["product_id"], "?"), "amount": amounts.amount(x["counted"], price.get(x["product_id"]))} for x in r["stock"]]}


def goods_of_day(conn, cid, dealer_id: int, salesman_id: int, day: date) -> list[dict]:
    """Per product what this salesman had on one day: from before, morning goods, extra goods, delivered, handed back, lost, and what is left.
    Deliveries use the morning goods first, then the extra ones."""
    lo = datetime.combine(day, time.min, tzinfo=DHAKA)
    p = {"c": cid, "d": dealer_id, "s": salesman_id, "day": day, "lo": lo, "hi": lo + timedelta(days=1)}
    rows = conn.execute(text("""select p.id product_id, p.name, p.ptr price,
            coalesce(sum(case when x.dst = 'sr' then x.qty when x.src = 'sr' then -x.qty else 0 end) filter (where x.at < :lo), 0)::int before,
            coalesce(sum(case when x.dst = 'sr' then x.qty when x.dst = 'dealer' and x.note like 'handover%' then -x.qty else 0 end) filter (where x.at >= :lo), 0)::int received,
            coalesce(sum(x.qty) filter (where x.at >= :lo and x.src = 'sr' and x.dst = 'shop'), 0)::int delivered,
            coalesce(sum(x.qty) filter (where x.at >= :lo and x.src = 'sr' and x.dst = 'dealer' and coalesce(x.note, '') not like 'handover%'), 0)::int handed_back,
            coalesce(sum(x.qty) filter (where x.at >= :lo and x.src = 'sr' and x.dst in ('lost', 'damaged')), 0)::int lost,
            coalesce(sum(case when x.dst = 'sr' then x.qty when x.src = 'sr' then -x.qty else 0 end), 0)::int remaining
        from stock_moves x join products p on p.id = x.product_id where x.company_id = :c and x.dealer_id = :d and x.salesman_id = :s and x.at < :hi and 'sr' in (x.src, x.dst)
        group by p.id order by p.name, p.id"""), p).mappings()
    extra = dict(conn.execute(text("""select (x->>'product_id')::int, sum(coalesce((x->>'counted')::int, (x->>'qty')::int))::int from handovers h, jsonb_array_elements(h.lines) x
        where h.company_id = :c and h.dealer_id = :d and h.salesman_id = :s and h.day = :day and h.extra group by 1"""), p).all())
    out = []
    for r in rows:
        if not any(r[k] for k in ("before", "received", "delivered", "handed_back", "lost", "remaining")):
            continue
        more = min(extra.get(r["product_id"], 0), r["received"])
        first = r["before"] + r["received"] - more
        out.append(dict(r) | {"extra": more, "normal": first, "extra_delivered": max(r["delivered"] - first, 0), "normal_delivered": min(r["delivered"], first)})
    return amounts.priced(out, {}, "before", "received", "extra", "normal", "delivered", "extra_delivered", "normal_delivered", "handed_back", "lost", "remaining")


def _today(conn, cid, salesman_id: int, dealer_id: int, day: date, at: datetime) -> dict:
    lo = datetime.combine(day, time.min, tzinfo=DHAKA)
    taken = conn.execute(text("""select (select coalesce(sum(paid), 0) from shop_ledger where company_id = :c and dealer_id = :d and salesman_id = :s and at >= :lo and at <= :at)
        + (select coalesce(sum(t.amount_collected), 0) from delivery_trips t join orders o on o.id = t.order_id where t.company_id = :c and o.dealer_id = :d and t.salesman_id = :s and t.at >= :lo and t.at <= :at) taken,
        (select coalesce(sum(cash_counted), 0) from sr_closings where company_id = :c and dealer_id = :d and salesman_id = :s and accepted_at >= :lo) submitted"""),
                         {"c": cid, "d": dealer_id, "s": salesman_id, "lo": lo, "at": at}).mappings().one()
    stops = missed_store.stops_of(conn, cid, salesman_id, day)
    return {"collected": float(taken["taken"]), "submitted": float(taken["submitted"]), "goods": goods_of_day(conn, cid, dealer_id, salesman_id, day),
            "returns": returned.with_salesman(conn, cid, dealer_id, salesman_id), "ended_at": attendance.ended_at(conn, cid, salesman_id, day),
            "closed": bool(conn.execute(text("select 1 from sr_day_ends where salesman_id = :s and day = :d"), {"s": salesman_id, "d": day}).scalar()),
            "missed": [{"id": s["shop_id"], "name": s["name"], "reason": s["miss_reason"], "note": s["miss_note"]} for s in stops if missed_store.is_missed(s)]}


def mine(conn, cid, salesman_id: int, dealer_id: int, at: datetime) -> dict:
    """What the salesman should hand over now, and the closing that still waits for the dealer."""
    money, goods = _money(conn, cid, salesman_id, dealer_id, at), _goods(conn, cid, dealer_id, salesman_id)
    n = stock.names(conn, cid, goods)
    last = conn.execute(text("""select id, day, submitted_at, cash_expected, cash_counted, stock, note, accepted_at, dealer_note from sr_closings
        where salesman_id = :s and dealer_id = :d order by id desc limit 1"""), {"s": salesman_id, "d": dealer_id}).mappings().first()
    return {"cash": float(money.get("cash", 0)), "other": {k: float(v) for k, v in money.items() if k != "cash"},
            "stock": [{"product_id": p, "name": n[p], "qty": q} for p, q in sorted(goods.items(), key=lambda x: n[x[0]])],
            "last": last and _show(conn, cid, dict(last)), "today": _today(conn, cid, salesman_id, dealer_id, at.astimezone(DHAKA).date(), at)}


def _say_why(conn, cid, salesman_id: int, day: date, why: dict[int, tuple[str, str | None]]) -> None:
    """The reasons wait next to the stops until the dealer accepts and the day closes."""
    for s in missed_store.stops_of(conn, cid, salesman_id, day):
        if not missed_store.is_missed(s) or s["result"]:
            continue
        reason, note = why.get(s["shop_id"], (None, None))
        if reason is None:
            raise HTTPException(422, f"Say why {s['name']} was missed.")
        if reason == "other" and not note:
            raise HTTPException(422, f"Write what happened at {s['name']}.")
        conn.execute(text("update sr_day_shops set miss_reason = :r, miss_note = :n where company_id = :c and salesman_id = :s and day = :d and shop_id = :i"),
                     {"r": reason, "n": note, "c": cid, "s": salesman_id, "d": day, "i": s["shop_id"]})


def finish(conn, cid, salesman_id: int, day: date, ended: datetime, at: datetime, by: str, tag: str) -> None:
    """The day is over: the work session stops, so the phone sends no more places, and the missed shops move on. Twice changes nothing."""
    if attendance.attendance_of(conn, cid, salesman_id, day):
        attendance.end_work(conn, cid, salesman_id, ended, at, day, tag)
    said = {s["shop_id"]: (s["miss_reason"], s["miss_note"]) for s in missed_store.stops_of(conn, cid, salesman_id, day) if s["miss_reason"]}
    missed_store.close_day(conn, cid, salesman_id, day, at, by, said, tag)


def end_by_dealer(conn, cid, dealer_id: int, salesman_id: int, day: date, reason: str, today: date, at: datetime, user_id) -> None:
    m = conn.execute(text("select coalesce(name, ext_id) as name, source_tag from salesmen where id = :s and company_id = :c and dealer_id = :d"), {"s": salesman_id, "c": cid, "d": dealer_id}).mappings().first()
    if m is None:
        raise HTTPException(404, "This is not one of your salesmen.")
    if not today - timedelta(days=7) <= day <= today:
        raise HTTPException(422, "Pick today or one of the last 7 days.")
    if conn.execute(text("select 1 from sr_day_ends where salesman_id = :s and day = :d"), {"s": salesman_id, "d": day}).scalar():
        raise HTTPException(409, "This day is already finished.")
    finish(conn, cid, salesman_id, day, at, at, "dealer", m["source_tag"])
    log_change(conn, cid, at, user_id, "day_ended_by_dealer", f"{m['name']}, {day}", None, None, reason)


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
    if b.reasons is not None:
        _say_why(conn, cid, salesman_id, day, {x.shop_id: (x.reason, x.note or None) for x in b.reasons})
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
    conn.execute(text("update returns set handed_at = :at where company_id = :c and dealer_id = :d and collected_by = :s and collected_at <= :sent and handed_at is null"),
                 {"at": at, "c": cid, "d": dealer_id, "s": sid, "sent": z["submitted_at"]})
    finish(conn, cid, sid, z["day"], z["submitted_at"], at, "dealer", z["source_tag"])
