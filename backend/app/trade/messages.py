"""What a shop tells its dealer about money (FIN-007): "I paid" and "this entry is wrong". A message never changes the ledger; the dealer's answer does."""
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.trade import dues


class PaidIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    amount: Decimal = Field(gt=0, le=100_000_000, decimal_places=2)
    method: dues.Method
    reference: str | None = Field(None, max_length=64)
    note: str | None = Field(None, max_length=500)
    client_key: str = Field(min_length=8, max_length=64)


class DisputeIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    entry_kind: Literal["order", "ledger"]
    entry_id: int
    note: str = Field(min_length=3, max_length=500)


class AnswerIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    accept: bool
    answer: str | None = Field(None, max_length=500)
    credit: Decimal | None = Field(None, gt=0, le=100_000_000, decimal_places=2)  # a wrong delivery: lower the due by this


INSERT = text("""insert into shop_messages (company_id, dealer_id, shop_id, kind, at, amount, method, reference, entry_kind, entry_id, note, status, entered_by, client_key, source_tag)
    values (:c, :d, :s, :kind, :at, :amount, :method, :ref, :ek, :ei, :note, 'open', :u, :k, :t) returning id""")
LIST = """select g.id, g.kind, g.at, g.shop_id, coalesce(s.name, s.ext_id) as shop, s.phone, g.amount, g.method, g.reference, g.entry_kind, g.entry_id, g.note, g.status, g.answer,
        g.answered_at, o.order_no, l.day entry_day, l.paid entry_paid, l.due_added entry_due from shop_messages g join shops s on s.id = g.shop_id
    left join orders o on g.entry_kind = 'order' and o.id = g.entry_id left join shop_ledger l on g.entry_kind = 'ledger' and l.id = g.entry_id where g.company_id = :c"""


def _rows(conn, where: str, **p) -> list[dict]:
    return [{**r, **{k: None if r[k] is None else float(r[k]) for k in ("amount", "entry_paid", "entry_due")}}
            for r in conn.execute(text(f"{LIST} and {where} order by g.status <> 'open', g.id desc limit 200"), p).mappings()]


def for_dealer(conn, cid, dealer_id: int) -> list[dict]:
    return _rows(conn, "g.dealer_id = :d", c=cid, d=dealer_id)


def for_shop(conn, cid, shop_id: int) -> list[dict]:
    return _rows(conn, "g.shop_id = :s", c=cid, s=shop_id)


def paid(conn, cid, dealer_id: int, shop_id: int, b: PaidIn, at: datetime, user_id, tag: str) -> None:
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"message:{shop_id}"})
    key = f"{shop_id}:{b.client_key}"[:64]
    if conn.execute(text("select 1 from shop_messages where company_id = :c and client_key = :k"), {"c": cid, "k": key}).scalar():
        return
    if b.method != "cash" and not b.reference:
        raise HTTPException(422, "Write the transaction number, so the dealer can find the money.")
    if b.reference and conn.execute(text("""select 1 from shop_messages where company_id = :c and method = :m and lower(reference) = lower(:r) and status <> 'refused'"""),
                                    {"c": cid, "m": b.method, "r": b.reference}).scalar():
        raise HTTPException(409, "This transaction number was already sent.")
    conn.execute(INSERT, dict(c=cid, d=dealer_id, s=shop_id, kind="payment", at=at, amount=b.amount, method=b.method, ref=b.reference or None, ek=None, ei=None, note=b.note or None,
                              u=user_id, k=key, t=tag))


def dispute(conn, cid, dealer_id: int, shop_id: int, b: DisputeIn, at: datetime, user_id, tag: str) -> None:
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"message:{shop_id}"})
    rows = dues.account(conn, cid, dealer_id, shop_id)["entries"]
    if (b.entry_kind, b.entry_id) not in {("order" if r["kind"] == "delivery" else "ledger", r["id"]) for r in rows}:
        raise HTTPException(404, "Entry not found.")
    if conn.execute(text("select 1 from shop_messages where shop_id = :s and kind = 'dispute' and status = 'open' and entry_kind = :k and entry_id = :i"),
                    {"s": shop_id, "k": b.entry_kind, "i": b.entry_id}).scalar():
        raise HTTPException(409, "You already told the dealer about this entry. Wait for the answer.")
    conn.execute(INSERT, dict(c=cid, d=dealer_id, s=shop_id, kind="dispute", at=at, amount=None, method=None, ref=None, ek=b.entry_kind, ei=b.entry_id, note=b.note, u=user_id, k=None, t=tag))


def answer(conn, cid, dealer_id: int, message_id: int, b: AnswerIn, day: date, at: datetime, user_id) -> None:
    """Yes to a payment books it once. Yes to a wrong ledger entry takes it back; yes to a wrong delivery needs the credit."""
    g = conn.execute(text("select * from shop_messages where id = :i and company_id = :c and dealer_id = :d for update"), {"i": message_id, "c": cid, "d": dealer_id}).mappings().first()
    if g is None:
        raise HTTPException(404, "Message not found.")
    if g["status"] != "open":
        raise HTTPException(409, "This message is already answered.")
    if not b.accept and not b.answer:
        raise HTTPException(422, "Write why. The shop sees it.")
    if b.accept and g["kind"] == "payment":
        note = " · ".join(x for x in (g["reference"], g["note"]) if x)[:500]
        dues.add_entry(conn, cid, dealer_id, g["shop_id"], dues.EntryIn(paid=g["amount"], method=g["method"], advance=True, note=note or None, client_key=f"message-{message_id}"),
                       day, at, user_id, "dealer", g["source_tag"])
    elif b.accept and g["entry_kind"] == "ledger":
        dues.reverse(conn, cid, dealer_id, g["entry_id"], b.answer or g["note"], day, at, user_id, "dealer")
    elif b.accept:
        if b.credit is None:
            raise HTTPException(422, "Enter how much to take off what the shop owes.")
        worth = conn.execute(text("select coalesce(sum(delivered_qty * unit_price), 0) from order_lines where order_id = :o"), {"o": g["entry_id"]}).scalar()
        if b.credit > worth:
            raise HTTPException(422, f"This delivery was worth ৳{worth:,.2f}. The credit cannot be more.")
        dues.add_credit(conn, cid, dealer_id, g["shop_id"], b.credit, b.answer or g["note"], day, at, user_id, "dealer", g["source_tag"], method="adjust")
    conn.execute(text("update shop_messages set status = :s, answer = :a, answered_at = :at, answered_by = :u where id = :i"),
                 {"s": "accepted" if b.accept else "refused", "a": b.answer or None, "at": at, "u": user_id, "i": message_id})
