"""A dealer buys from the company: ask in cartons, the company approves all, part or none, and sends the goods with a numbered challan.

Sending writes a lifting, so the goods the dealer then counts (receipts.py), the reports and the forecast use one record."""
import json
from datetime import date, datetime, timedelta
from decimal import Decimal
from math import ceil

from fastapi import HTTPException
from sqlalchemy import text

from app.clock import DHAKA
from app.pictures import PRODUCT
from app.trade import amounts, dealer_accounts, liftings, receipts, stock
from app.trade import prices as price_list
from app.trade.change_log import log_change

OPEN = ("asked", "approved")


def suggest(free: int, sold: int, days: int, case_size: int, cover_days: int, coming: int = 0, safety_days: float = 0) -> int:
    """Cartons that bring the free pieces, with those on the way, up to `cover_days` and a safety stock at the pace of the last `days` days.
    0 when there is enough. Without sales only pieces that shops already wait for (`free` below zero) count."""
    if not case_size:
        return 0
    return max(0, ceil((max(sold, 0) / days * (cover_days + safety_days) - free - coming) / case_size))


def state(on_hand: int, free: int, left: float | None, coming: int) -> str:
    """How a product stands: out, critical (more promised than there is, or gone within a day), low, ok; `coming` when goods on the way close the gap."""
    s = "out" if on_hand <= 0 else "critical" if free < 0 or (left is not None and left < 1) else "low" if left is not None and left < 3 else "ok"
    return "coming" if s != "ok" and coming > 0 and free + coming >= 0 else s


def on_the_way(conn, cid, dealer_id: int, today: date) -> dict[int, int]:
    """Pieces asked from the company or sent and not counted yet."""
    out: dict[int, int] = {}
    for r in conn.execute(text("""select (x->>'product_id')::int p, sum(coalesce((x->>'approved')::int, (x->>'cartons')::int) * coalesce(p.case_size, 0))::int q
            from company_orders o, jsonb_array_elements(o.lines) x join products p on p.id = (x->>'product_id')::int
            where o.company_id = :c and o.dealer_id = :d and o.status in ('asked', 'approved') group by 1"""), {"c": cid, "d": dealer_id}):
        out[r.p] = r.q
    for d in receipts.waiting(conn, cid, dealer_id, today):
        for x in d["lines"]:
            out[x["product_id"]] = out.get(x["product_id"], 0) + (x["remaining"] or 0)
    return out


def board(conn, cid, dealer_id: int, at: datetime, today: date, cover_days: int, safety_days: float) -> dict:
    """Every product of the dealer: what shops ordered, what is here, with salesmen and on the way, what to buy, and the amounts."""
    now, sold, coming = stock.view(conn, cid, dealer_id, at), stock.sold_pieces(conn, cid, dealer_id, at), on_the_way(conn, cid, dealer_id, today)
    asked = dict(conn.execute(text("""select l.product_id, sum(l.qty)::int from orders o join order_lines l on l.order_id = o.id
        where o.company_id = :c and o.dealer_id = :d and o.status = 'requested' group by 1"""), {"c": cid, "d": dealer_id}).all())
    out = []
    for p in now["products"]:
        i, here = p["id"], p["store"] + p["with_salesmen"]
        free, way = p["free"] - asked.get(i, 0), coming.get(i, 0)
        carts = suggest(free, sold.get(i, 0), stock.SALES_DAYS, p["case_size"] or 0, cover_days, way, safety_days) if now["tracked"] else 0
        x = p | {"product_id": i, "ordered": p["ordered"] + asked.get(i, 0), "waiting_answer": asked.get(i, 0), "free": free, "coming": way, "sold": sold.get(i, 0), "suggested": carts,
                 "suggested_qty": carts * (p["case_size"] or 0), "state": state(here, free, p["days_left"], way) if now["tracked"] else None}
        out += amounts.priced([x], {}, "ordered", "store", "with_salesmen", "delivered_today", "coming", "suggested_qty")
    return {"tracked": now["tracked"], "cover_days": cover_days, "safety_days": safety_days, "products": out}


def goods(conn, cid, dealer_id: int, at: datetime, today: date, cover_days: int, safety_days: float = 0) -> dict:
    """What the dealer can buy in cartons, the emptiest first, with a suggestion when the dealer keeps stock here."""
    now = board(conn, cid, dealer_id, at, today, cover_days, safety_days)
    have = {p["id"]: p for p in now["products"]} if now["tracked"] else {}
    rows = conn.execute(text(f"""select p.id, p.name, p.category, p.case_size, {price_list.PRICE_ON} * p.case_size price, {PRODUCT} picture
        from products p where p.company_id = :c and p.case_size > 0 and {price_list.PRICE_ON} > 0 order by p.name, p.id"""), {"c": cid, "day": today}).mappings()
    out = []
    for r in rows:
        s = have.get(r["id"])
        out.append(dict(r) | {"price": float(r["price"]), "free": s and s["free"], "days_left": s and s["days_left"], "low": bool(s and s["low"]),
                              "suggested": s["suggested"] if s else 0, "coming": s["coming"] if s else 0, "store": s and s["store"], "with_salesmen": s and s["with_salesmen"], "ordered": s and s["ordered"],
                              "state": s and s["state"], "piece_price": amounts.amount(1, r["price"] / r["case_size"])})
    out.sort(key=lambda x: (x["days_left"] is None, x["days_left"] or 0, x["name"]))
    return {"tracked": now["tracked"], "cover_days": cover_days, "products": out}


def _view(conn, rows) -> list[dict]:
    rows = [dict(r) for r in rows]
    ids = {x["product_id"] for r in rows for x in r["lines"]}
    known = {p.id: p for p in conn.execute(text("select id, name, case_size from products where id = any(:i)"), {"i": list(ids)})}
    got = _received(conn, rows, {i: p.case_size or 0 for i, p in known.items()})
    for r in rows:
        here, over = got.get(r["id"], ({}, False))
        lines = []
        for x in r["lines"]:
            p = known.get(x["product_id"])
            size = p.case_size if p else None
            each = x["price"] / size if size else None
            agreed = x["cartons"] if x.get("approved") is None else x["approved"]
            pieces, back = agreed * (size or 0), here.get(x["product_id"], 0)
            lines.append(x | {"name": p.name if p else "?", "case_size": size, "sent": x.get("approved") or 0 if r["status"] == "sent" else 0, "received": back,
                              "remaining": 0 if over or r["status"] in ("rejected", "cancelled") else max(pieces - back, 0), "received_amount": amounts.amount(back, each),
                              "remaining_amount": 0.0 if over or r["status"] in ("rejected", "cancelled") else amounts.amount(max(pieces - back, 0), each), "amount": amounts.amount(x["cartons"], x["price"])})
        r["lines"], r["complete"] = lines, over
        r["total"] = amounts.total((x["cartons"], x["price"]) for x in lines)
        r["approved_total"] = None if r["decided_at"] is None else amounts.total((x.get("approved") or 0, x["price"]) for x in lines)
        r["received_total"], r["remaining_total"] = (amounts.total((1, x[k]) for x in lines) for k in ("received_amount", "remaining_amount"))
    return rows


def _received(conn, rows: list[dict], size: dict[int, int]) -> dict[int, tuple[dict[int, int], bool]]:
    """{order: (pieces of each product that the dealer counted, the day is complete)}."""
    out, by_day = {}, {}
    for r in sorted(rows, key=lambda r: r["id"]):
        if r["status"] == "sent":
            by_day.setdefault((r["dealer_id"], r["sent_day"]), []).append((r["id"], {x["product_id"]: (x.get("approved") or 0) * size.get(x["product_id"], 0) for x in r["lines"]}))
    for (dealer, day), orders in by_day.items():
        full = conn.execute(text("select lines from lifting_receipts where dealer_id = :d and day = :day"), {"d": dealer, "day": day}).scalar()
        got = {x["product_id"]: x["got"] for x in full} if full is not None else {i: x["got"] for i, x in receipts.counted(conn, dealer, day).get(day, {}).items()}
        out |= {i: (x, full is not None) for i, x in receipts.share(orders, got).items()}
    return out


SELECT = """select o.id, o.dealer_id, d.name dealer, o.status, o.lines, o.note, o.asked_at, o.decided_at, o.answer, o.challan_no, o.sent_day, o.expected_day, o.source_tag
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


def decide(conn, cid, order_id: int, approved: dict[int, int], answer: str | None, at: datetime, user_id, limit_ok: bool = False, expected_day: date | None = None) -> None:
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
    if expected_day and expected_day < at.astimezone(DHAKA).date():
        raise HTTPException(422, "The expected day must be today or later.")
    over, policy = dealer_accounts.over_limit(conn, cid, o["dealer_id"], sum((Decimal(str(x["price"])) * x["approved"] for x in lines), Decimal(0)), order_id)
    if status == "approved" and over and policy.block:
        raise HTTPException(409, f"This order takes {o['dealer']} ৳{over:,.2f} over the credit limit, and your credit policy does not allow that. Approve less, book a payment, or raise the limit.")
    if status == "approved" and over and not limit_ok:
        raise HTTPException(428, f"This order takes {o['dealer']} ৳{over:,.2f} over the credit limit. Approve that, or send less.")
    conn.execute(text("update company_orders set status = :s, lines = cast(:l as jsonb), answer = :a, decided_at = :at, decided_by = :u, expected_day = :e where id = :o"),
                 {"e": expected_day if status == "approved" else None, "s": status, "l": json.dumps(lines), "a": answer, "at": at, "u": user_id, "o": order_id})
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
