"""A dealer buys from the company: ask in cartons, the company approves all, part or none, and sends the goods with a numbered challan.

Sending writes a lifting, so the goods the dealer then counts (receipts.py), the reports and the forecast use one record."""
import json
from datetime import date, datetime, timedelta
from decimal import Decimal
from math import ceil

from fastapi import HTTPException
from sqlalchemy import text

from app.pictures import PRODUCT
from app.trade import dealer_accounts, liftings, receipts, stock
from app.trade import prices as price_list
from app.trade.change_log import log_change

OPEN = ("asked", "approved")


def suggest(free: int, sold: int, days: int, case_size: int, cover_days: int) -> int:
    """Cartons that bring the free pieces up to `cover_days` at the pace of the last `days` days; 0 when there is enough or nothing was sold."""
    if sold <= 0 or not case_size:
        return 0
    return max(0, ceil((sold / days * cover_days - free) / case_size))


def goods(conn, cid, dealer_id: int, at: datetime, today: date, cover_days: int) -> dict:
    """What the dealer can buy in cartons, the emptiest first, with a suggestion when the dealer keeps stock here."""
    now = stock.view(conn, cid, dealer_id, at)
    have = {p["id"]: p for p in now["products"]} if now["tracked"] else {}
    sold = stock.sold_pieces(conn, cid, dealer_id, at)
    rows = conn.execute(text(f"""select p.id, p.name, p.category, p.case_size, {price_list.PRICE_ON} * p.case_size price, {PRODUCT} picture
        from products p where p.company_id = :c and p.case_size > 0 and {price_list.PRICE_ON} > 0 order by p.name, p.id"""), {"c": cid, "day": today}).mappings()
    out = []
    for r in rows:
        s = have.get(r["id"])
        out.append(dict(r) | {"price": float(r["price"]), "free": s and s["free"], "days_left": s and s["days_left"], "low": bool(s and s["low"]),
                              "suggested": suggest(s["free"], sold.get(r["id"], 0), stock.SALES_DAYS, r["case_size"], cover_days) if s else 0})
    out.sort(key=lambda x: (x["days_left"] is None, x["days_left"] or 0, x["name"]))
    return {"tracked": now["tracked"], "cover_days": cover_days, "products": out}


def _view(conn, rows) -> list[dict]:
    rows = [dict(r) for r in rows]
    ids = {x["product_id"] for r in rows for x in r["lines"]}
    names = dict(conn.execute(text("select id, name from products where id = any(:i)"), {"i": list(ids)}).all())
    for r in rows:
        r["lines"] = [x | {"name": names.get(x["product_id"], "?")} for x in r["lines"]]
        r["total"] = round(sum(x["cartons"] * x["price"] for x in r["lines"]), 2)
        r["approved_total"] = None if r["decided_at"] is None else round(sum((x.get("approved") or 0) * x["price"] for x in r["lines"]), 2)
    return rows


SELECT = """select o.id, o.dealer_id, d.name dealer, o.status, o.lines, o.note, o.asked_at, o.decided_at, o.answer, o.challan_no, o.sent_day, o.source_tag
    from company_orders o join dealers d on d.id = o.dealer_id where o.company_id = :c"""


def of_dealer(conn, cid, dealer_id: int) -> list[dict]:
    return _view(conn, conn.execute(text(SELECT + " and o.dealer_id = :d order by o.id desc limit 50"), {"c": cid, "d": dealer_id}).mappings())


def of_company(conn, cid) -> list[dict]:
    """What waits for the company first, then the newest."""
    return _view(conn, conn.execute(text(SELECT + " order by o.status = 'asked' desc, o.status = 'approved' desc, o.id desc limit 200"), {"c": cid}).mappings())


def ask(conn, cid, dealer_id: int, wanted: dict[int, int], note: str | None, client_key: str, at: datetime, today: date, user_id, tag: str) -> int:
    """One order. The price of today is written into it. The same key again is the same order."""
    stock.lock(conn, dealer_id)
    if not conn.execute(text("select active from dealers where id = :d"), {"d": dealer_id}).scalar():
        raise HTTPException(409, "The company set your account to inactive. Call the company.")
    old = conn.execute(text("select id from company_orders where dealer_id = :d and client_key = :k"), {"d": dealer_id, "k": client_key}).scalar()
    if old:
        return old
    prices = {r.id: r for r in conn.execute(text(f"select p.id, p.case_size, {price_list.PRICE_ON} ptr from products p where p.company_id = :c and p.id = any(:i)"),
                                            {"c": cid, "i": list(wanted), "day": today})}
    if wanted.keys() - prices.keys():
        raise HTTPException(422, "Unknown product: pick products from the list.")
    if any(not p.case_size or not p.ptr for p in prices.values()):
        raise HTTPException(422, "A product has no carton size or no price yet. Ask the company to set it.")
    lines = [{"product_id": i, "cartons": n, "price": float(prices[i].ptr * prices[i].case_size)} for i, n in sorted(wanted.items())]
    return conn.execute(text("""insert into company_orders (company_id, dealer_id, status, lines, note, client_key, asked_at, asked_by, source_tag)
        values (:c, :d, 'asked', cast(:l as jsonb), :n, :k, :at, :u, :t) returning id"""),
                        dict(c=cid, d=dealer_id, l=json.dumps(lines), n=note, k=client_key, at=at, u=user_id, t=tag)).scalar_one()


def _one(conn, cid, order_id: int, dealer_id: int | None = None):
    r = conn.execute(text("""select o.*, d.name dealer from company_orders o join dealers d on d.id = o.dealer_id where o.id = :o and o.company_id = :c
        and (cast(:d as int) is null or o.dealer_id = :d) for update of o"""), {"o": order_id, "c": cid, "d": dealer_id}).mappings().first()
    if r is None:
        raise HTTPException(404, "Order not found.")
    return r


def cancel(conn, cid, dealer_id: int, order_id: int) -> None:
    if _one(conn, cid, order_id, dealer_id)["status"] != "asked":
        raise HTTPException(409, "The company already answered this order.")
    conn.execute(text("update company_orders set status = 'cancelled' where id = :o"), {"o": order_id})


def decide(conn, cid, order_id: int, approved: dict[int, int], answer: str | None, at: datetime, user_id, limit_ok: bool = False) -> None:
    """`approved`: product -> cartons. Every carton is all, zero everywhere is none. Less than asked needs a word to the dealer.
    `limit_ok`: yes, although the dealer goes over the credit limit; the company's policy can forbid that."""
    o = _one(conn, cid, order_id)
    dealer_accounts.lock(conn, o["dealer_id"])
    if o["status"] != "asked":
        raise HTTPException(409, "This order is already answered.")
    if approved.keys() != {x["product_id"] for x in o["lines"]}:
        raise HTTPException(422, "Answer every product of the order; enter 0 for one that is not sent.")
    lines = [x | {"approved": approved[x["product_id"]]} for x in o["lines"]]
    if any(x["approved"] > x["cartons"] for x in lines):
        raise HTTPException(422, "You cannot approve more than the dealer asked for.")
    if any(x["approved"] < x["cartons"] for x in lines) and not answer:
        raise HTTPException(422, "Write why the dealer gets less; the dealer sees it.")
    status = "approved" if any(approved.values()) else "rejected"
    over, policy = dealer_accounts.over_limit(conn, cid, o["dealer_id"], sum((Decimal(str(x["price"])) * x["approved"] for x in lines), Decimal(0)), order_id)
    if status == "approved" and over and policy.block:
        raise HTTPException(409, f"This order takes {o['dealer']} ৳{over:,.2f} over the credit limit, and your credit policy does not allow that. Approve less, book a payment, or raise the limit.")
    if status == "approved" and over and not limit_ok:
        raise HTTPException(428, f"This order takes {o['dealer']} ৳{over:,.2f} over the credit limit. Approve that, or send less.")
    conn.execute(text("update company_orders set status = :s, lines = cast(:l as jsonb), answer = :a, decided_at = :at, decided_by = :u where id = :o"),
                 {"s": status, "l": json.dumps(lines), "a": answer, "at": at, "u": user_id, "o": order_id})
    log_change(conn, cid, at, user_id, f"company_order_{status}", o["dealer"], o["lines"], lines, "; ".join(x for x in (answer, f"৳{over:,.2f} over the credit limit" if status == "approved" and over else None) if x) or None)


def send(conn, cid, order_id: int, day: date, today: date, at: datetime, user_id) -> str:
    """Write the challan and the lifting of the day. shortcut: two orders sent to one dealer on one day are counted together; receipts per challan when dealers ask for it."""
    o = _one(conn, cid, order_id)
    if o["status"] != "approved":
        raise HTTPException(409, "Only an approved order can be sent, and only once.")
    if not today - timedelta(days=7) <= day <= today:
        raise HTTPException(422, "The goods left today or in the last 7 days. Pick that day.")
    stock.lock(conn, o["dealer_id"])
    if receipts.received(conn, cid, [day], o["dealer_id"]):
        raise HTTPException(409, "The dealer already counted the goods of this day. Pick another day.")
    rows = [dict(c=cid, d=o["dealer_id"], day=day, p=x["product_id"], n=x["approved"], a=liftings.line_amount(x["approved"], None, None, x["approved"] * x["price"]), t=o["source_tag"])
            for x in o["lines"] if x["approved"]]
    conn.execute(text("insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag) values (:c, :day, :d, :p, :n, :a, :t)"), rows)
    challan = f"CH-{day:%y%m%d}-{order_id}"
    conn.execute(text("update company_orders set status = 'sent', challan_no = :n, sent_day = :day, sent_at = :at, sent_by = :u where id = :o"),
                 {"n": challan, "day": day, "at": at, "u": user_id, "o": order_id})
    log_change(conn, cid, at, user_id, "company_order_sent", o["dealer"], None, {"challan": challan, "day": str(day)})
    return challan
