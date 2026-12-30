"""Goods a shop gives back (INV-006). The shop or the salesman asks; a salesman may collect the goods; the dealer looks at them and decides.
Between shop and dealer they lie apart ("sr_ret"): nobody can sell them, and they are in no stock of the dealer.
Good pieces go back to the store, spoiled ones to the damaged goods, and a credit lowers what the shop owes."""
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.collect import events
from app.erp_config import get_erp_config
from app.trade import amounts, dues, photos, stock


class ReturnIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    product_id: int
    qty: int = Field(ge=1, le=100_000)
    reason: str = Field(min_length=1, max_length=40)
    note: str | None = Field(None, max_length=500)
    client_key: str | None = Field(None, min_length=8, max_length=64)
    collected: bool = False  # the salesman has the goods in hand already


class DecideIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    approve: bool
    condition: Literal["good", "damaged"] = "damaged"
    decision: Literal["credit", "replace", "none"] = "credit"
    credit: Decimal | None = Field(None, ge=0, decimal_places=2)  # empty: pieces x the price the shop paid
    note: str | None = Field(None, max_length=500)


# the last price this shop paid, else today's price
PRICE = """coalesce((select l.unit_price from order_lines l join orders o on o.id = l.order_id where o.company_id = t.company_id and o.shop_id = t.shop_id
           and l.product_id = t.product_id and l.delivered_qty > 0 order by o.id desc limit 1), p.ptr)"""
LIST = f"""select t.id, t.day, t.shop_id, coalesce(s.name, s.ext_id) as shop, t.product_id, p.name product, t.qty, t.reason, t.note, t.status, t.condition,
        t.decision, t.credit, t.decided_at, t.decision_note, t.entered_role, {PRICE} price, t.collected_at, t.handed_at, t.collected_by, coalesce(m.name, m.ext_id) as salesman,
        t.dealer_id
    from returns t join shops s on s.id = t.shop_id join products p on p.id = t.product_id left join salesmen m on m.id = t.collected_by where t.company_id = :c"""


def _rows(conn, cid, found) -> list[dict]:
    rows = [_row(r) for r in found]
    proof = photos.of(conn, cid, return_ids=[r["id"] for r in rows])
    return [{**r, "photos": proof.get(("return", r["id"]), [])} for r in rows]


def _row(r) -> dict:
    return {**r, "price": None if r["price"] is None else float(r["price"]), "credit": None if r["credit"] is None else float(r["credit"]), "amount": amounts.amount(r["qty"], r["price"])}


def _paid(conn, cid, rows: list[dict]) -> list[dict]:
    """For the open ones: did the shop pay for the last delivery of this product? yes, part, no, or empty when nobody knows."""
    books: dict[tuple[int, int], dict[int, dict]] = {}
    for r in rows:
        if r["status"] != "requested" or r["dealer_id"] is None:
            continue
        key = (r["dealer_id"], r["shop_id"])
        if key not in books:
            books[key] = {e["id"]: e for e in dues.account(conn, cid, *key)["entries"] if e["kind"] == "delivery"}
        o = conn.execute(text("""select o.id from order_lines l join orders o on o.id = l.order_id where o.company_id = :c and o.shop_id = :s and l.product_id = :p and l.delivered_qty > 0
            order by o.id desc limit 1"""), {"c": cid, "s": r["shop_id"], "p": r["product_id"]}).scalar()
        e = books[key].get(o)
        r["paid"] = None if e is None or e["open"] is None else "yes" if e["open"] <= 0 else "part" if e["open"] < e["debit"] else "no"
    return rows


def with_salesman(conn, cid, dealer_id: int, salesman_id: int) -> list[dict]:
    """Collected at shops and not checked by the dealer yet."""
    return _paid(conn, cid, _rows(conn, cid, conn.execute(text(LIST + " and t.dealer_id = :d and t.collected_by = :s and t.status = 'requested' order by t.id"),
                                                          {"c": cid, "d": dealer_id, "s": salesman_id}).mappings()))


def to_collect(conn, cid, dealer_id: int, shop_id: int) -> list[dict]:
    """What a salesman can take back at this shop."""
    return _rows(conn, cid, conn.execute(text(LIST + " and t.dealer_id = :d and t.shop_id = :s and t.status = 'requested' and t.collected_at is null order by t.id"),
                                         {"c": cid, "d": dealer_id, "s": shop_id}).mappings())


def for_dealer(conn, cid, dealer_id: int) -> list[dict]:
    """Open requests first, then the last decided ones."""
    return _paid(conn, cid, _rows(conn, cid, conn.execute(text(LIST + """ and t.dealer_id = :d and t.status <> 'closed'
        order by t.status <> 'requested', case when t.status = 'requested' then t.id end, t.id desc limit 200"""), {"c": cid, "d": dealer_id}).mappings()))


def for_shop(conn, cid, shop_id: int) -> list[dict]:
    return _rows(conn, cid, conn.execute(text(LIST + " and t.shop_id = :s order by t.id desc limit 100"), {"c": cid, "s": shop_id}).mappings())


def dealer_of(conn, cid, shop_id: int) -> int | None:
    """The dealer who serves the shop today."""
    return conn.execute(text("""select k.dealer_id from route_shops rs join routes r on r.id = rs.route_id join markets k on k.id = r.market_id
        where rs.company_id = :c and rs.shop_id = :s and k.dealer_id is not null order by rs.route_id limit 1"""), {"c": cid, "s": shop_id}).scalar()


def ask(conn, cid, dealer_id: int | None, shop_id: int, body: ReturnIn, day: date, user_id, role: str, tag: str) -> int:
    reasons = get_erp_config()["return_reasons"].value
    if body.reason not in reasons:
        raise HTTPException(422, f"Reason '{body.reason}' is not on the list: {', '.join(reasons)}.")
    if not conn.execute(text("select 1 from products where id = :p and company_id = :c"), dict(p=body.product_id, c=cid)).scalar():
        raise HTTPException(422, "Unknown product: pick a product from the list.")
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"return:{shop_id}"})
    if body.client_key and (old := conn.execute(text("select id from returns where company_id = :c and client_key = :k"),
                                                {"c": cid, "k": body.client_key}).scalar()):
        return old
    if role == "shop":  # a salesman may find goods from before this app; the dealer sees them anyway
        got, back = conn.execute(text("""select (select coalesce(sum(l.delivered_qty), 0) from order_lines l join orders o on o.id = l.order_id
              where o.company_id = :c and o.shop_id = :s and l.product_id = :p),
            (select coalesce(sum(qty), 0) from returns where company_id = :c and shop_id = :s and product_id = :p and status in ('requested', 'approved'))"""),
                                 {"c": cid, "s": shop_id, "p": body.product_id}).one()
        if body.qty > got - back:
            raise HTTPException(422, f"You can give back at most {max(got - back, 0)} pieces of this product.")
    return conn.execute(text("""insert into returns (company_id, day, shop_id, product_id, qty, reason, note, entered_by, entered_role, status, dealer_id,
        client_key, source_tag) values (:c, :day, :s, :p, :q, :r, :n, :u, :role, 'requested', :d, :k, :t) returning id"""),
                        dict(c=cid, day=day, s=shop_id, p=body.product_id, q=body.qty, r=body.reason, n=body.note or None, u=user_id, role=role,
                             d=dealer_id, k=body.client_key, t=tag)).scalar()


def collect(conn, cid, dealer_id: int, salesman_id: int, return_id: int, at: datetime, user_id) -> None:
    """The salesman took the goods at the shop. The same salesman again changes nothing."""
    r = conn.execute(text("select * from returns where id = :i and company_id = :c and dealer_id = :d for update"), {"i": return_id, "c": cid, "d": dealer_id}).mappings().first()
    if r is None:
        raise HTTPException(404, "Return not found.")
    if r["collected_at"] is not None and r["collected_by"] == salesman_id:
        return
    if r["status"] != "requested" or r["collected_at"] is not None:
        raise HTTPException(409, "This return is already collected or decided.")
    conn.execute(text("update returns set collected_at = :at, collected_by = :s where id = :i"), {"at": at, "s": salesman_id, "i": return_id})
    if stock.tracked(conn, cid, dealer_id):
        stock.lock(conn, dealer_id)
        stock.move(conn, cid, dealer_id, "collect", "shop", "sr_ret", {r["product_id"]: r["qty"]}, at, user_id, "sr", r["source_tag"], salesman_id=salesman_id, return_id=return_id)


def _moved(conn, return_id: int) -> bool:
    return bool(conn.execute(text("select 1 from stock_moves where return_id = :i and dst = 'sr_ret' limit 1"), {"i": return_id}).scalar())


def decide(conn, cid, dealer_id: int, return_id: int, b: DecideIn, day: date, at: datetime, user_id, role: str) -> None:
    r = conn.execute(text(f"""select t.*, {PRICE} price, p.name product from returns t join products p on p.id = t.product_id
        where t.id = :i and t.company_id = :c and t.dealer_id = :d for update of t"""), {"i": return_id, "c": cid, "d": dealer_id}).mappings().first()
    if r is None:
        raise HTTPException(404, "Return not found.")
    if r["status"] != "requested":
        raise HTTPException(409, "This return is already decided.")
    if not b.approve and not b.note:
        raise HTTPException(422, "Write why you do not take the goods back. The shop sees it.")
    credit = None
    if b.approve and b.decision == "credit":
        most = None if r["price"] is None else r["price"] * r["qty"]
        credit = most if b.credit is None else b.credit
        if credit is None:
            raise HTTPException(422, "This product has no price. Enter the credit.")
        if most is not None and credit > most:
            raise HTTPException(422, f"The credit can be at most ৳{most:,.2f}: {r['qty']} pieces at the price the shop paid.")
    conn.execute(text("""update returns set status = :st, condition = :co, decision = :de, credit = :cr, decided_at = :at, decided_by = :u, decision_note = :n,
                         handed_at = coalesce(handed_at, case when collected_at is not null then cast(:at as timestamptz) end) where id = :i"""),
                 dict(st="approved" if b.approve else "rejected", co=b.condition if b.approve else None, de=b.decision if b.approve else None, cr=credit,
                      at=at, u=user_id, n=b.note or None, i=return_id))
    src = "sr_ret" if _moved(conn, return_id) else "shop"
    if not b.approve:
        if src == "sr_ret":  # the shop gets its goods back
            stock.move(conn, cid, dealer_id, "give_back", src, "shop", {r["product_id"]: r["qty"]}, at, user_id, role, r["source_tag"], salesman_id=r["collected_by"], return_id=return_id)
        return
    if stock.tracked(conn, cid, dealer_id):
        stock.lock(conn, dealer_id)
        stock.move(conn, cid, dealer_id, "return", src, "dealer" if b.condition == "good" else "damaged", {r["product_id"]: r["qty"]}, at, user_id, role,
                   r["source_tag"], return_id=return_id)
    events.add(conn, cid, f"return:{return_id}", "return", r["shop_id"], at, r["source_tag"])
    if credit:
        dues.add_credit(conn, cid, dealer_id, r["shop_id"], credit, f"{r['product']} x {r['qty']}", day, at, user_id, role, r["source_tag"])
