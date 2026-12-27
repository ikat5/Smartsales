"""Suggestions for the dealer: shops that may pay late, and shops that may run out. Each with its evidence; nothing changes by itself."""
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import text

from app.erp_config import get_erp_config
from app.trade import dues, refill

SHOWN = 50


def late_payer(promises: list[tuple[date, date | None]], oldest: date | None, today: date, late_days: int) -> dict | None:
    """`promises`: (promised day, day it was closed or None). Told only with a sign: a promise that was not kept, or a bill open longer than `late_days`."""
    broken = sum(1 for day, closed in promises if (closed or today) > day)
    age = (today - oldest).days if oldest else 0
    if not broken and age <= late_days:
        return None
    return {"broken": broken, "promises": len(promises), "oldest_days": age}


def pay_late(conn, cid, dealer_id: int, today: date) -> list[dict]:
    p = {"c": cid, "d": dealer_id}
    owing = {i: r for i, r in dues.balances(conn, cid, dealer_id).items() if r["owed"] > 0}
    by: dict[int, list[dict]] = defaultdict(list)
    for r in conn.execute(text(dues.ROWS_SQL), p | {"s": None}).mappings():
        by[r["shop_id"]].append(dict(r))
    promises: dict[int, list] = defaultdict(list)
    for r in conn.execute(text("""select shop_id, promised_day, (closed_at at time zone 'Asia/Dhaka')::date closed from shop_ledger
            where company_id = :c and dealer_id = :d and promised_day >= :a"""), p | {"a": today - timedelta(days=refill.LOOK_BACK)}):
        promises[r.shop_id].append((r.promised_day, r.closed))
    limit, out = int(get_erp_config()["late_pay_days"].value), []
    for i, s in owing.items():
        left = dues.still_open(by[i])
        days = [r["day"] for r in by[i] if left.get((r["kind"], r["id"]), 0) > 0]
        sign = late_payer(promises[i], min(days, default=None), today, limit)
        if sign:
            out.append({"id": i, "name": s["name"], "phone": s["phone"], "owed": s["owed"]} | sign)
    return sorted(out, key=lambda x: (-x["broken"], -x["oldest_days"], x["name"]))[:SHOWN]


def run_out(conn, cid, dealer_id: int, today: date) -> list[dict]:
    cfg = get_erp_config()
    got: dict[int, list] = defaultdict(list)
    for r in conn.execute(text("""select o.shop_id, (x->>'product_id')::int p, (t.at at time zone 'Asia/Dhaka')::date d, (x->>'delivered')::int q from delivery_trips t
            join orders o on o.id = t.order_id, jsonb_array_elements(t.lines) x where t.company_id = :c and o.dealer_id = :d and t.outcome = 'delivered'
            and (t.at at time zone 'Asia/Dhaka')::date between :a and :b"""), {"c": cid, "d": dealer_id, "a": today - timedelta(days=refill.LOOK_BACK), "b": today}):
        got[r.shop_id].append((r.p, r.d, r.q))
    due = {i: [x for x in refill.suggest(rows, today, int(cfg["refill_min_deliveries"].value), float(cfg["refill_stopped_gaps"].value)) if x["state"] == "due"] for i, rows in got.items()}
    ids = [i for i, x in due.items() if x]
    # what is already ordered is on its way, so it is no suggestion
    coming = {(r.shop_id, r.product_id) for r in conn.execute(text("""select o.shop_id, l.product_id from orders o join order_lines l on l.order_id = o.id
        where o.company_id = :c and o.shop_id = any(:i) and (o.status in ('requested', 'placed') or o.rest_open)"""), {"c": cid, "i": ids})}
    sold = dict(conn.execute(text("select id, name from products where company_id = :c and discontinued_on is null and ptr > 0"), {"c": cid}).all())
    out = []
    for s in conn.execute(text("select id, coalesce(name, ext_id) as name, phone from shops where company_id = :c and id = any(:i) and closed is null"), {"c": cid, "i": ids}):
        goods = [{k: x[k] for k in ("product_id", "qty", "gap_days", "since_days")} | {"name": sold[x["product_id"]]} for x in due[s.id] if x["product_id"] in sold and (s.id, x["product_id"]) not in coming]
        if goods:
            out.append({"id": s.id, "name": s.name, "phone": s.phone, "products": goods})
    return sorted(out, key=lambda x: (-len(x["products"]), x["name"]))[:SHOWN]
