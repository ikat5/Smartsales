"""What shops owe their dealer ("baki"), and the day they promised to pay.

Owed = delivered goods - money collected at delivery + older dues - later payments and credits for returned goods. Below zero it is an
advance. Entries are never changed: a mistake gets an opposite entry (`reverse`). A delivery without a collected amount
is unknown: it is counted apart and never taken as unpaid."""
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

# one row per shop of dealer :d in company :c
DUES = """(select x.shop_id, coalesce(sum(x.amount), 0) owed, count(*) filter (where x.amount is null) unknown from (
    select o.shop_id, (select coalesce(sum(l.delivered_qty * l.unit_price), 0) from order_lines l where l.order_id = o.id) - v.amount_collected amount
    from deliveries v join orders o on o.id = v.order_id left join routes r on r.id = o.route_id left join markets k on k.id = r.market_id
    where v.company_id = :c and coalesce(o.dealer_id, k.dealer_id) = :d
    union all select g.shop_id, g.due_added - g.paid from shop_ledger g where g.company_id = :c and g.dealer_id = :d) x group by x.shop_id)"""
PROMISE = """(select max(g.promised_day) from shop_ledger g where g.company_id = :c and g.dealer_id = :d and g.shop_id = s.id
             and g.closed_at is null and g.promised_day is not null)"""  # at most one is open


# every delivery and ledger entry of one shop, or of every shop of the dealer when :s is null
ROWS_SQL = """
        select 'delivery' kind, o.id, o.shop_id, v.delivered_at at, (v.delivered_at at time zone 'Asia/Dhaka')::date as day, o.order_no,
               (select coalesce(sum(l.delivered_qty * l.unit_price), 0) from order_lines l where l.order_id = o.id) debit, v.amount_collected credit,
               null method, null note, null reverses_id, false reversed, null salesman, null reference
        from deliveries v join orders o on o.id = v.order_id left join routes r on r.id = o.route_id left join markets k on k.id = r.market_id
        where v.company_id = :c and (cast(:s as bigint) is null or o.shop_id = :s) and coalesce(o.dealer_id, k.dealer_id) = :d
        union all select case when g.reverses_id is not null then 'reversal' when g.method in ('return', 'adjust') then g.method when g.paid <> 0 then 'payment' else 'older_due' end,
               g.id, g.shop_id, coalesce(g.at, g.day::timestamp at time zone 'Asia/Dhaka'), g.day, null, g.due_added, g.paid, g.method, g.note, g.reverses_id,
               exists (select 1 from shop_ledger z where z.reverses_id = g.id), coalesce(m.name, m.ext_id), g.reference
        from shop_ledger g left join salesmen m on m.id = g.salesman_id
        where g.company_id = :c and (cast(:s as bigint) is null or g.shop_id = :s) and g.dealer_id = :d and (g.paid <> 0 or g.due_added <> 0) order by at, kind, id"""


Method = Literal["cash", "bkash", "nagad", "rocket", "bank"]


class EntryIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    paid: Decimal = Field(Decimal(0), ge=0, le=100_000_000, decimal_places=2)
    due_added: Decimal = Field(Decimal(0), ge=0, le=100_000_000, decimal_places=2)  # an older due from the dealer's own book
    method: Method = "cash"
    advance: bool = False  # the shop pays more than it owes, on purpose
    promised_day: date | None = None
    reference: str | None = Field(None, max_length=64)  # transaction number of a wallet or a bank
    note: str | None = Field(None, max_length=500)
    client_key: str | None = Field(None, min_length=8, max_length=64)


def balances(conn, cid, dealer_id: int, shop_ids: list[int] | None = None) -> dict[int, dict]:
    """{shop: owed, promised_day, unknown, name, phone}: these shops, or every shop with an amount or an unknown one."""
    rows = conn.execute(text(f"""select s.id, coalesce(s.name, s.ext_id) as name, s.phone, u.owed, u.unknown, {PROMISE} promised_day
        from {DUES} u join shops s on s.id = u.shop_id
        where case when cast(:ids as bigint[]) is null then u.owed <> 0 or u.unknown > 0 else s.id = any(:ids) end"""),
                        {"c": cid, "d": dealer_id, "ids": shop_ids}).mappings()
    return {r["id"]: {**r, "owed": float(r["owed"]), "promised_day": r["promised_day"] if r["owed"] > 0 else None} for r in rows}


def _owed(conn, cid, dealer_id: int, shop_id: int) -> Decimal:
    return conn.execute(text(f"select u.owed from {DUES} u where u.shop_id = :s"), {"c": cid, "d": dealer_id, "s": shop_id}).scalar() or Decimal(0)


def over_limit(conn, cid, dealer_id: int, shop_id: int, adds) -> Decimal:
    """By how much `adds` takes the shop over its limit; accepted goods that are still to come count. 0 without a limit."""
    limit = conn.execute(text("select credit_limit from shops where id = :s"), {"s": shop_id}).scalar()
    if limit is None:
        return Decimal(0)
    coming = conn.execute(text("""select coalesce(sum((l.qty - coalesce(l.delivered_qty, 0)) * l.unit_price), 0) from orders o join order_lines l on l.order_id = o.id
        where o.company_id = :c and o.shop_id = :s and o.dealer_id = :d and (o.status = 'placed' or o.rest_open)"""), {"c": cid, "s": shop_id, "d": dealer_id}).scalar()
    return max(_owed(conn, cid, dealer_id, shop_id) + coming + adds - limit, Decimal(0))


def close_if_paid(conn, cid, dealer_id: int, shop_id: int, at: datetime) -> None:
    """Everything is paid, so an open promise is kept. Without this, the next credit would look late at once."""
    if _owed(conn, cid, dealer_id, shop_id) <= 0:
        conn.execute(text("""update shop_ledger set closed_at = :at where company_id = :c and dealer_id = :d and shop_id = :s
                             and promised_day is not null and closed_at is null"""), {"at": at, "c": cid, "d": dealer_id, "s": shop_id})


def _lock(conn, dealer_id: int, shop_id: int) -> None:
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"dues:{dealer_id}:{shop_id}"})


def add_entry(conn, cid, dealer_id: int, shop_id: int, e: EntryIn, day: date, at: datetime, user_id, role: str, tag: str,
              salesman_id: int | None = None) -> dict:
    """Store one entry. A new promise replaces the open one. Returns what the shop owes now."""
    _lock(conn, dealer_id, shop_id)
    p = {"c": cid, "d": dealer_id, "s": shop_id}
    again = e.client_key and conn.execute(text("select 1 from shop_ledger where company_id = :c and client_key = :k"),
                                          {"c": cid, "k": e.client_key}).scalar()
    if not again:
        if not e.paid and not e.due_added and not e.promised_day:
            raise HTTPException(422, "Enter an amount or a payment day.")
        if e.promised_day and not day <= e.promised_day <= day + timedelta(days=365):
            raise HTTPException(422, "The payment day must be today or later, within one year.")
        before = _owed(conn, cid, dealer_id, shop_id) + e.due_added
        if e.paid > before and not e.advance:
            raise HTTPException(422, f"This shop owes ৳{max(before, 0):,.2f}. If more was paid, save it as an advance, or the dealer first adds the older due.")
        if e.promised_day and e.paid >= before:
            raise HTTPException(422, "Nothing is left to pay, so no payment day is needed.")
        new = conn.execute(text("""insert into shop_ledger (company_id, dealer_id, shop_id, day, paid, due_added, promised_day, note, client_key,
            entered_by, entered_role, source_tag, at, method, salesman_id, reference) values (:c, :d, :s, :day, :paid, :due, :pd, :n, :k, :u, :r, :t, :at, :m, :sr, :ref) returning id"""),
                           p | dict(day=day, paid=e.paid, due=e.due_added, pd=e.promised_day, n=e.note or None, k=e.client_key, u=user_id,
                                    r=role, t=tag, at=at, m=e.method if e.paid else None, sr=salesman_id, ref=e.reference or None)).scalar()
        if e.promised_day:
            conn.execute(text("""update shop_ledger set closed_at = :at where company_id = :c and dealer_id = :d and shop_id = :s
                                 and promised_day is not null and closed_at is null and id <> :new"""), p | {"at": at, "new": new})
        close_if_paid(conn, cid, dealer_id, shop_id, at)
    now = balances(conn, cid, dealer_id, [shop_id])[shop_id]
    out = {k: now[k] for k in ("owed", "promised_day")}
    if e.client_key and e.paid:  # the receipt: read back from the book, so a second sending shows the same one
        r = conn.execute(text("select id, at, paid, method, reference from shop_ledger where company_id = :c and client_key = :k"), {"c": cid, "k": e.client_key}).mappings().one()
        out["receipt"] = dict(r) | {"paid": float(r["paid"])}
    return out


def add_credit(conn, cid, dealer_id: int, shop_id: int, amount, note: str, day: date, at: datetime, user_id, role: str, tag: str,
               method: str = "return") -> None:
    """Goods taken back, or a delivery the dealer corrects ("adjust"), lower what the shop owes. No money moves."""
    _lock(conn, dealer_id, shop_id)
    conn.execute(text("""insert into shop_ledger (company_id, dealer_id, shop_id, day, paid, note, entered_by, entered_role, source_tag, at, method)
        values (:c, :d, :s, :day, :a, :n, :u, :r, :t, :at, :m)"""),
                 dict(c=cid, d=dealer_id, s=shop_id, day=day, a=amount, n=note, u=user_id, r=role, t=tag, at=at, m=method))
    close_if_paid(conn, cid, dealer_id, shop_id, at)


def reverse(conn, cid, dealer_id: int, entry_id: int, note: str, day: date, at: datetime, user_id, role: str) -> dict:
    """Take back a wrong entry with an opposite one; both stay in the book."""
    e = conn.execute(text("select * from shop_ledger where id = :i and company_id = :c and dealer_id = :d"), {"i": entry_id, "c": cid, "d": dealer_id}).mappings().first()
    if e is None:
        raise HTTPException(404, "Entry not found.")
    _lock(conn, dealer_id, e["shop_id"])
    if e["reverses_id"] or conn.execute(text("select 1 from shop_ledger where reverses_id = :i"), {"i": entry_id}).scalar():
        raise HTTPException(409, "This entry is already taken back.")
    if not e["paid"] and not e["due_added"]:
        raise HTTPException(422, "This entry has no amount. Enter a new payment day instead.")
    if e["method"] == "return":
        raise HTTPException(422, "This credit belongs to returned goods. Add an older due if it was wrong.")
    conn.execute(text("""insert into shop_ledger (company_id, dealer_id, shop_id, day, paid, due_added, note, entered_by, entered_role, source_tag, at, method,
        salesman_id, reverses_id) values (:c, :d, :s, :day, :p, :due, :n, :u, :r, :t, :at, :m, :sr, :i)"""),
                 dict(c=cid, d=dealer_id, s=e["shop_id"], day=day, p=-e["paid"], due=-e["due_added"], n=note, u=user_id, r=role, t=e["source_tag"], at=at,
                      m=e["method"], sr=e["salesman_id"], i=entry_id))
    return balances(conn, cid, dealer_id, [e["shop_id"]])[e["shop_id"]]


def still_open(rows: list[dict]) -> dict[tuple[str, int], Decimal]:
    """{(kind, id): unpaid part} of the entries that add to a due, `rows` oldest first. Money pays the oldest entry first.
    A delivery whose collected amount nobody wrote down is left out, as in the balance."""
    pool = sum((-min(r["debit"], 0) for r in rows), Decimal(0)) + sum((r["credit"] for r in rows if r["credit"] is not None), Decimal(0))
    out = {}
    for r in rows:
        if r["debit"] <= 0 or r["credit"] is None:
            continue
        paid = max(min(pool, r["debit"]), Decimal(0))
        pool -= paid
        out[(r["kind"], r["id"])] = r["debit"] - paid
    return out


def account(conn, cid, dealer_id: int, shop_id: int) -> dict:
    """The shop's page in the khata: every delivery and entry, oldest first in the sums and newest first on the page."""
    rows = [dict(r) for r in conn.execute(text(ROWS_SQL), {"c": cid, "s": shop_id, "d": dealer_id}).mappings()]
    total = Decimal(0)
    unpaid = still_open(rows)
    for r in rows:
        total += 0 if r["credit"] is None else r["debit"] - r["credit"]  # an unknown amount is not counted, as in `balances`
        left = unpaid.get((r["kind"], r["id"]))
        r |= {"debit": float(r["debit"]), "credit": None if r["credit"] is None else float(r["credit"]), "balance": float(total),
              "open": None if left is None else float(left)}
    now = balances(conn, cid, dealer_id, [shop_id]).get(shop_id) or {}
    limit = conn.execute(text("select credit_limit from shops where id = :s"), {"s": shop_id}).scalar()
    return {"credit_limit": None if limit is None else float(limit), "owed": now.get("owed", 0.0), "promised_day": now.get("promised_day"), "unknown": now.get("unknown", 0), "entries": rows[::-1][:200]}
