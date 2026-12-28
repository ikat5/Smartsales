"""What each dealer owes the company, and how much more the dealer may order.

One account from two records that exist already: goods sent (`liftings`) and the company's cash book (`dealer_cash`). A balance is never stored
(ADR 0004). An invoice is what the company sent to a dealer on one day. Entries are never changed: a mistake gets an opposite entry."""
import json
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.erp_config import get_erp_config
from app.trade import books
from app.trade.change_log import log_change
from app.trade.dues import Method

ZERO = Decimal(0)
AGES = ((30, "d0_30"), (60, "d31_60"), (90, "d61_90"), (None, "older"))
# the same columns as dues.ROWS_SQL, so books.py reads both. `kind` 'delivery' is an invoice of the company
ROWS_SQL = """
    select 'delivery' kind, null::int id, l.dealer_id, l.day, coalesce(sum(l.amount), 0) debit, 0::numeric credit, null method, null reference, null note, null::jsonb allocations,
           null::int reverses_id, false reversed, null::timestamptz at, sum(l.cartons) cartons, count(*) filter (where l.amount is null) unpriced, min(l.source_tag) source_tag
      from liftings l where l.company_id = :c and l.dealer_id is not null and (cast(:d as int) is null or l.dealer_id = :d) and l.cartons > 0 group by l.dealer_id, l.day
    union all select case when x.reverses_id is not null then 'reversal' when x.kind is null then case when x.cash_in >= x.cash_out then 'payment' else 'refund' end else x.kind end,
           x.id, x.dealer_id, x.day, case when x.kind = 'credit' then 0 else x.due end, x.cash_in - x.cash_out - case when x.kind = 'credit' then x.due else 0 end,
           case when x.kind = 'credit' then 'adjust' else x.method end, x.reference, x.note, x.allocations, x.reverses_id, exists (select 1 from dealer_cash z where z.reverses_id = x.id), x.at, null, 0, x.source_tag
      from dealer_cash x where x.company_id = :c and (cast(:d as int) is null or x.dealer_id = :d) and x.kind is distinct from 'closing'
    order by day, kind, id"""


class Allocation(BaseModel):
    day: date  # the day of the invoice
    amount: Decimal = Field(gt=0, le=1_000_000_000, decimal_places=2)


class PaymentIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    day: date
    amount: Decimal = Field(gt=0, le=1_000_000_000, decimal_places=2)
    method: Method
    reference: str | None = Field(None, max_length=64)
    allocations: list[Allocation] = Field(default_factory=list, max_length=200)
    advance: bool = False  # more than the dealer owes, on purpose
    again: bool = False  # the same cash amount on the same day a second time, on purpose
    note: str | None = Field(None, max_length=500)
    client_key: str = Field(min_length=8, max_length=64)


class CorrectionIn(BaseModel):
    """An older due from before this system, or a credit for goods that were missing or broken. No money moves."""
    model_config = ConfigDict(str_strip_whitespace=True)
    day: date
    kind: str = Field(pattern="^(opening|credit)$")
    amount: Decimal = Field(gt=0, le=1_000_000_000, decimal_places=2)
    note: str = Field(min_length=3, max_length=500)
    client_key: str = Field(min_length=8, max_length=64)


class CreditPolicy(BaseModel):
    count_requests: bool  # orders of the dealer that nobody answered yet
    count_approved: bool  # approved cartons that are not sent yet
    block: bool  # true: above the limit nothing can be approved; false: with a second, named yes


# ---------- pure ----------
def settle(rows: list[dict]) -> tuple[dict[tuple[str, date | int], Decimal], Decimal]:
    """({(kind, day of the invoice or id of an older due): unpaid part}, what is paid too much), `rows` of one dealer, oldest first.
    A payment first pays the invoices it names; the rest of all money pays the oldest. A payment that was taken back names nothing."""
    open_: dict[tuple[str, date | int], Decimal] = {}
    pool = ZERO
    for r in rows:
        if r["debit"] > 0:
            open_[(r["kind"], r["day"] if r["kind"] == "delivery" else r["id"])] = r["debit"]
        elif r["kind"] == "refund":  # money given back is owed until it is covered
            open_[("refund", r["id"])] = -r["credit"]
            continue
        else:
            pool -= r["debit"]
        pool += r["credit"]
    for r in rows:
        for a in [] if r["reversed"] else r["allocations"] or []:
            key = ("delivery", date.fromisoformat(a["day"]))
            part = min(Decimal(str(a["amount"])), open_.get(key, ZERO))
            if part > 0:
                open_[key] -= part
                pool -= part
    for key in open_:
        part = max(min(pool, open_[key]), ZERO)
        open_[key] -= part
        pool -= part
    return open_, max(pool, ZERO)


def ages(rows: list[dict], open_: dict, day: date) -> dict[str, Decimal]:
    """The unpaid amounts by the age of their invoice, in days."""
    out = {name: ZERO for _, name in AGES}
    by_id = {r["id"]: r["day"] for r in rows if r["id"] is not None}
    for (kind, k), amount in open_.items():
        old = (day - (k if kind == "delivery" else by_id[k])).days
        out[next(name for most, name in AGES if most is None or old <= most)] += amount
    return out


def exposure(balance: Decimal, requested: Decimal, approved: Decimal, p: CreditPolicy) -> Decimal:
    """What the dealer would owe when everything that is counted arrives. An advance lowers it."""
    return balance + (requested if p.count_requests else ZERO) + (approved if p.count_approved else ZERO)


def balance_of(rows: list[dict]) -> Decimal:
    return sum((r["debit"] - r["credit"] for r in rows), ZERO)


# ---------- database ----------
def lock(conn, dealer_id: int) -> None:
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"dealer-account:{dealer_id}"})


def rows_of(conn, cid, dealer_id: int | None = None) -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = defaultdict(list)
    for r in conn.execute(text(ROWS_SQL), {"c": cid, "d": dealer_id}).mappings():
        out[r["dealer_id"]].append(dict(r))
    return out


def policy(conn, cid) -> CreditPolicy:
    own = conn.execute(text("select profile->'dealer_credit' from companies where id = :c"), {"c": cid}).scalar() or {}
    return CreditPolicy(**{**get_erp_config()["dealer_credit_policy"].value, **own})


def save_policy(conn, cid, p: CreditPolicy, at: datetime, user_id) -> None:
    old = policy(conn, cid)
    conn.execute(text("update companies set profile = coalesce(profile, '{}'::jsonb) || jsonb_build_object('dealer_credit', cast(:p as jsonb)) where id = :c"), {"p": p.model_dump_json(), "c": cid})
    log_change(conn, cid, at, user_id, "dealer_credit_policy", None, old.model_dump(), p.model_dump())


def _orders(conn, cid, dealer_id: int | None = None, without: int | None = None) -> dict[int, tuple[Decimal, Decimal]]:
    """{dealer: (value of orders nobody answered, value approved and not sent)}."""
    return {r.dealer_id: (r.asked or ZERO, r.approved or ZERO) for r in conn.execute(text("""select o.dealer_id,
            sum((x->>'cartons')::numeric * (x->>'price')::numeric) filter (where o.status = 'asked') asked,
            sum(coalesce((x->>'approved')::numeric, 0) * (x->>'price')::numeric) filter (where o.status = 'approved') approved
        from company_orders o, jsonb_array_elements(o.lines) x where o.company_id = :c and o.status in ('asked', 'approved') and (cast(:d as int) is null or o.dealer_id = :d)
          and o.id is distinct from cast(:w as bigint) group by o.dealer_id"""), {"c": cid, "d": dealer_id, "w": without})}


def _credit(balance: Decimal, orders: tuple[Decimal, Decimal], limit, p: CreditPolicy) -> dict:
    used = exposure(balance, *orders, p)
    return {"limit": None if limit is None else float(limit), "requested": float(orders[0]), "approved": float(orders[1]), "exposure": float(used),
            "room": None if limit is None else float(limit - used)}


def over_limit(conn, cid, dealer_id: int, adds: Decimal, without: int | None = None) -> tuple[Decimal, CreditPolicy]:
    """By how much `adds` takes the dealer over the limit, beside the order `without` itself; 0 without a limit."""
    p = policy(conn, cid)
    limit = conn.execute(text("select credit_limit from dealers where id = :d"), {"d": dealer_id}).scalar()
    if limit is None:
        return ZERO, p
    used = exposure(balance_of(rows_of(conn, cid, dealer_id)[dealer_id]), *_orders(conn, cid, dealer_id, without).get(dealer_id, (ZERO, ZERO)), p)
    return max(used + adds - limit, ZERO), p


def account(conn, cid, dealer_id: int, day: date) -> dict:
    """The dealer's account: every invoice with its unpaid part, every entry, the credit. The newest first."""
    d = conn.execute(text("select id, code, name, phone, active, credit_limit from dealers where id = :d and company_id = :c"), {"d": dealer_id, "c": cid}).mappings().first()
    if d is None:
        raise HTTPException(404, "Dealer not found.")
    rows = rows_of(conn, cid, dealer_id)[dealer_id]
    open_, advance = settle(rows)
    challans: dict[date, list[str]] = defaultdict(list)
    for r in conn.execute(text("select sent_day, challan_no from company_orders where company_id = :c and dealer_id = :d and status = 'sent' order by id"), {"c": cid, "d": dealer_id}):
        challans[r.sent_day].append(r.challan_no)
    total, out = ZERO, []
    for r in rows:
        total += r["debit"] - r["credit"]
        key = ("delivery", r["day"]) if r["kind"] == "delivery" else (r["kind"], r["id"])
        out.append({k: r[k] for k in ("kind", "id", "day", "method", "reference", "note", "reversed", "reverses_id", "at", "source_tag")}
                   | {"debit": float(r["debit"]), "credit": float(r["credit"]), "balance": float(total), "open": float(open_[key]) if key in open_ else None, "allocations": r["allocations"] or [],
                      "invoice": f"INV-{r['day']:%y%m%d}-{dealer_id}" if r["kind"] == "delivery" else None, "challans": challans.get(r["day"], []) if r["kind"] == "delivery" else [], "unpriced": r["unpriced"]})
    p = policy(conn, cid)
    return {"dealer": {k: d[k] for k in ("id", "code", "name", "phone", "active")}, "balance": float(total), "advance": float(advance), "policy": p.model_dump(),
            "credit": _credit(total, _orders(conn, cid, dealer_id).get(dealer_id, (ZERO, ZERO)), d["credit_limit"], p), "ages": {k: float(v) for k, v in ages(rows, open_, day).items()},
            "unpriced": sum(r["unpriced"] for r in rows), "entries": out[::-1][:400]}


def receivables(conn, cid, day: date) -> dict:
    """What all dealers owe, and the balanced books behind it."""
    rows, orders, p = rows_of(conn, cid), _orders(conn, cid), policy(conn, cid)
    out = []
    for d in conn.execute(text("select id, code, name, active, credit_limit, removed_at from dealers where company_id = :c order by name, id"), {"c": cid}).mappings():
        mine = rows.get(d["id"], [])
        open_, advance = settle(mine)
        balance = balance_of(mine)
        if d["removed_at"] and not balance:
            continue  # a removed dealer stays here only while money is open
        out.append({k: d[k] for k in ("id", "code", "name", "active")} | {
            "sent": float(sum((r["debit"] for r in mine if r["kind"] == "delivery"), ZERO)), "paid": float(sum((r["credit"] for r in mine if r["method"] != "adjust"), ZERO)), "balance": float(balance),
            "advance": float(advance), "unpriced": sum(r["unpriced"] for r in mine), "last_paid": max((r["day"] for r in mine if r["kind"] == "payment" and not r["reversed"]), default=None),
            "ages": {k: float(v) for k, v in ages(mine, open_, day).items()}, "credit": _credit(balance, orders.get(d["id"], (ZERO, ZERO)), d["credit_limit"], p),
            "source_tag": "simulated" if any(r["source_tag"] == "simulated" for r in mine) else "real"})
    book = books.trial_balance([r for mine in rows.values() for r in mine])
    totals = [sum((x[side] for x in book.values()), ZERO) for side in ("debit", "credit")]
    owed = sum((balance_of(m) for m in rows.values()), ZERO)
    receivable = sum((x["debit"] - x["credit"] for a, x in book.items() if a == "receivable"), ZERO)
    return {"day": day, "dealers": out, "total": float(owed), "policy": p.model_dump(),
            "books": {"accounts": [{"account": a, "debit": float(x["debit"]), "credit": float(x["credit"])} for a, x in sorted(book.items())], "debit": float(totals[0]), "credit": float(totals[1]),
                      "balanced": totals[0] == totals[1] and receivable == owed}}


def _check(conn, cid, dealer_id: int, client_key: str) -> tuple[bool, str]:
    """(this entry is here already, the dealer's name). 404 for a dealer of another company."""
    name = conn.execute(text("select name from dealers where id = :d and company_id = :c"), {"d": dealer_id, "c": cid}).scalar()
    if name is None:
        raise HTTPException(404, "Dealer not found.")
    lock(conn, dealer_id)
    return bool(conn.execute(text("select 1 from dealer_cash where company_id = :c and client_key = :k"), {"c": cid, "k": client_key}).scalar()), name


INSERT = text("""insert into dealer_cash (company_id, day, dealer_id, cash_in, cash_out, due, kind, method, reference, allocations, note, client_key, reverses_id, at, entered_by, source_tag)
    values (:c, :day, :d, :i, :o, :due, :kind, :m, :r, cast(:al as jsonb), :n, :k, :rev, :at, :u, :t) returning id""")


def pay(conn, cid, dealer_id: int, b: PaymentIn, today: date, at: datetime, user_id, tag: str) -> None:
    done, name = _check(conn, cid, dealer_id, b.client_key)
    if done:
        return
    if b.day > today:
        raise HTTPException(422, "The day cannot be in the future.")
    if b.method != "cash" and not b.reference:
        raise HTTPException(422, "Write the transaction number, so the payment can be found at the bank or the wallet.")
    if b.reference:  # one transfer pays one dealer: the lock is on the whole company
        conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"dealer-reference:{cid}:{b.method}:{b.reference.lower()}"})
        old = conn.execute(text("""select x.day, d.name from dealer_cash x join dealers d on d.id = x.dealer_id where x.company_id = :c and x.method = :m and lower(x.reference) = lower(:r) and x.reverses_id is null
            and not exists (select 1 from dealer_cash z where z.reverses_id = x.id)"""), {"c": cid, "m": b.method, "r": b.reference}).first()
        if old:
            raise HTTPException(409, f"This transaction number is already booked: {old.name}, {old.day}.")
    elif not b.again and conn.execute(text("""select 1 from dealer_cash x where x.company_id = :c and x.dealer_id = :d and x.day = :day and x.cash_in = :a and coalesce(x.method, 'cash') = 'cash' and x.kind is distinct from 'closing'
            and x.reverses_id is null and not exists (select 1 from dealer_cash z where z.reverses_id = x.id)"""), {"c": cid, "d": dealer_id, "day": b.day, "a": b.amount}).scalar():
        raise HTTPException(428, "The same cash amount is already booked for this dealer on this day. Save it again only if there were two payments.")
    rows = rows_of(conn, cid, dealer_id)[dealer_id]
    open_, balance = settle(rows)[0], balance_of(rows)
    if len({a.day for a in b.allocations}) < len(b.allocations):
        raise HTTPException(422, "Name each invoice once.")
    for a in b.allocations:
        left = open_.get(("delivery", a.day), ZERO)
        if a.amount > left:
            raise HTTPException(422, f"The invoice of {a.day} has ৳{left:,.2f} open, not ৳{a.amount:,.2f}.")
    if sum((a.amount for a in b.allocations), ZERO) > b.amount:
        raise HTTPException(422, "The invoices add up to more than the payment.")
    if b.amount > balance and not b.advance:
        raise HTTPException(422, f"This dealer owes ৳{max(balance, ZERO):,.2f}. If more was paid, save it as an advance.")
    conn.execute(INSERT, dict(c=cid, day=b.day, d=dealer_id, i=b.amount, o=0, due=0, kind="payment", m=b.method, r=b.reference or None, n=b.note or None, k=b.client_key, rev=None, at=at, u=user_id, t=tag,
                              al=json.dumps([{"day": str(a.day), "amount": str(a.amount)} for a in b.allocations]) if b.allocations else None))
    log_change(conn, cid, at, user_id, "dealer_payment", name, {"owed": balance}, {"paid": b.amount, "method": b.method, "reference": b.reference, "owed": balance - b.amount}, b.note, tag)


def correct(conn, cid, dealer_id: int, b: CorrectionIn, today: date, at: datetime, user_id, tag: str) -> None:
    done, name = _check(conn, cid, dealer_id, b.client_key)
    if done:
        return
    if b.day > today:
        raise HTTPException(422, "The day cannot be in the future.")
    conn.execute(INSERT, dict(c=cid, day=b.day, d=dealer_id, i=0, o=0, due=b.amount if b.kind == "opening" else -b.amount, kind=b.kind, m=None, r=None, al=None, n=b.note, k=b.client_key, rev=None, at=at, u=user_id, t=tag))
    log_change(conn, cid, at, user_id, f"dealer_{b.kind}", name, None, {"amount": b.amount}, b.note, tag)


def take_back(conn, cid, entry_id: int, reason: str, today: date, at: datetime, user_id) -> int:
    """An opposite entry; both stay. Returns the dealer."""
    e = conn.execute(text("select x.*, d.name from dealer_cash x join dealers d on d.id = x.dealer_id where x.id = :i and x.company_id = :c"), {"i": entry_id, "c": cid}).mappings().first()
    if e is None:
        raise HTTPException(404, "Entry not found.")
    if e["kind"] == "closing":
        raise HTTPException(409, "This is the money of a salesman's hand-over. The dealer corrects it, not this page.")
    lock(conn, e["dealer_id"])
    if e["reverses_id"] or conn.execute(text("select 1 from dealer_cash where reverses_id = :i"), {"i": entry_id}).scalar():
        raise HTTPException(409, "This entry is already taken back.")
    conn.execute(INSERT, dict(c=cid, day=today, d=e["dealer_id"], i=-e["cash_in"], o=-e["cash_out"], due=-e["due"], kind="credit" if e["kind"] == "credit" else "reversal", m=e["method"], r=e["reference"], al=None,
                              n=reason, k=None, rev=entry_id, at=at, u=user_id, t=e["source_tag"]))
    log_change(conn, cid, at, user_id, "dealer_taken_back", e["name"], {"entry": entry_id, "day": e["day"], "cash_in": e["cash_in"], "cash_out": e["cash_out"], "due": e["due"]}, None, reason, e["source_tag"])
    return e["dealer_id"]


def set_limit(conn, cid, dealer_id: int, limit: Decimal | None, at: datetime, user_id) -> None:
    old = conn.execute(text("select name, credit_limit from dealers where id = :d and company_id = :c for update"), {"d": dealer_id, "c": cid}).first()
    if old is None:
        raise HTTPException(404, "Dealer not found.")
    conn.execute(text("update dealers set credit_limit = :l where id = :d"), {"l": limit, "d": dealer_id})
    log_change(conn, cid, at, user_id, "dealer_credit_limit", old.name, {"limit": old.credit_limit}, {"limit": limit})
