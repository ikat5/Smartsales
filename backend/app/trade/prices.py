"""Trade prices with a start date (PRC-001). `products.ptr` is the price that counts now. A change is written down before its day and
taken over by the first write after it, so no timed job is needed; reads in between already use it. An order keeps the price of its day."""
from datetime import date, datetime
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import text

from app.pictures import PRODUCT

# the price of product p on day :day
PRICE_ON = """coalesce((select x.old_ptr from product_prices x where x.product_id = p.id and x.applied_at is not null and x.from_day > :day order by x.from_day limit 1),
    (select x.ptr from product_prices x where x.product_id = p.id and x.applied_at is null and x.from_day <= :day order by x.from_day desc limit 1), p.ptr)"""


def apply_due(conn, cid, day: date, at: datetime) -> None:
    """Take over the changes whose day has come, the oldest first."""
    for r in conn.execute(text("""select x.id, x.product_id, x.ptr from product_prices x where x.company_id = :c and x.applied_at is null and x.from_day <= :day
                                  order by x.from_day for update"""), {"c": cid, "day": day}).all():
        conn.execute(text("""update product_prices set applied_at = :at, old_ptr = (select ptr from products where id = :p) where id = :i"""),
                     {"at": at, "p": r.product_id, "i": r.id})
        conn.execute(text("update products set ptr = :v where id = :p"), {"v": r.ptr, "p": r.product_id})


def on_day(conn, cid, day: date, ids: list[int] | None = None) -> dict[int, Decimal | None]:
    return dict(conn.execute(text(f"select p.id, {PRICE_ON} from products p where p.company_id = :c and (cast(:ids as int[]) is null or p.id = any(:ids))"),
                             {"c": cid, "day": day, "ids": ids}).all())


def current(conn, cid) -> dict[int, Decimal | None]:
    return dict(conn.execute(text("select id, ptr from products where company_id = :c"), {"c": cid}).all())


def record(conn, cid, before: dict, day: date, at: datetime, user_id, tag: str) -> None:
    """Keep the change when `products.ptr` was written directly (product form, upload). `before`: `current` from before the write."""
    rows = [dict(c=cid, p=i, f=day, v=v, old=before[i], at=at, u=user_id, t=tag) for i, v in current(conn, cid).items() if i in before and v is not None and v != before[i]]
    if rows:
        conn.execute(text("""insert into product_prices (company_id, product_id, from_day, ptr, old_ptr, applied_at, entered_by, source_tag)
            values (:c, :p, :f, :v, :old, :at, :u, :t) on conflict (product_id, from_day) do update set ptr = excluded.ptr, entered_by = excluded.entered_by"""), rows)


def _product(conn, cid, product_id: int):
    p = conn.execute(text("select id, mrp from products where id = :p and company_id = :c for update"), {"p": product_id, "c": cid}).first()
    if p is None:
        raise HTTPException(404, "Product not found.")
    return p


def schedule(conn, cid, product_id: int, from_day: date, ptr: Decimal, day: date, at: datetime, user_id, tag: str) -> None:
    """A second change for the same day replaces the first one while that day has not come."""
    p = _product(conn, cid, product_id)
    if from_day < day:
        raise HTTPException(422, "The start day must be today or later. Orders of past days keep their price.")
    if p.mrp is not None and ptr > p.mrp:
        raise HTTPException(422, "The trade price cannot be above the MRP.")
    apply_due(conn, cid, day, at)
    if from_day == day:
        old = current(conn, cid)
        conn.execute(text("update products set ptr = :v where id = :p"), {"v": ptr, "p": product_id})
        record(conn, cid, old, day, at, user_id, tag)
        return
    conn.execute(text("""insert into product_prices (company_id, product_id, from_day, ptr, entered_by, source_tag) values (:c, :p, :f, :v, :u, :t)
        on conflict (product_id, from_day) do update set ptr = excluded.ptr, entered_by = excluded.entered_by"""),
                 {"c": cid, "p": product_id, "f": from_day, "v": ptr, "u": user_id, "t": tag})


def withdraw(conn, cid, product_id: int, price_id: int, day: date) -> None:
    if not conn.execute(text("delete from product_prices where id = :i and product_id = :p and company_id = :c and applied_at is null and from_day > :day"),
                        {"day": day, "i": price_id, "p": product_id, "c": cid}).rowcount:
        raise HTTPException(404, "There is no such change, or it already counts.")


def discontinue(conn, cid, product_id: int, day: date | None) -> None:
    _product(conn, cid, product_id)
    conn.execute(text("update products set discontinued_on = :d where id = :p"), {"d": day, "p": product_id})


def listing(conn, cid, day: date) -> list[dict]:
    """Every product with the price of today and its changes, the newest first."""
    rows = [dict(r) | {"price": r["price"] and float(r["price"]), "mrp": r["mrp"] and float(r["mrp"]), "changes": []} for r in conn.execute(text(
        f"select p.id, p.sku, p.name, p.mrp, p.discontinued_on, p.source_tag, {PRODUCT} picture, {PRICE_ON} price from products p where p.company_id = :c order by p.name, p.id"),
        {"c": cid, "day": day}).mappings()]
    by = {r["id"]: r for r in rows}
    for x in conn.execute(text("""select id, product_id, from_day, ptr, old_ptr, applied_at from product_prices where company_id = :c order by from_day desc"""), {"c": cid}).mappings():
        by[x["product_id"]]["changes"].append({"id": x["id"], "from_day": x["from_day"], "ptr": float(x["ptr"]), "old_ptr": x["old_ptr"] and float(x["old_ptr"]),
                                               "waiting": x["applied_at"] is None and x["from_day"] > day})
    return rows
