"""Proof photos of a delivery, of returned goods, or of damaged goods from the company."""
from datetime import datetime

from fastapi import HTTPException, UploadFile
from sqlalchemy import text

from app import blobs
from app.shops.store import read_photo

MOST = 4  # for one record


def _key(cid, photo_id: int) -> str:
    return f"shopfiles/{cid}/records/{photo_id}"  # below the folder that goes with the company's data


def add(conn, cid, file: UploadFile, at: datetime, user_id, tag: str, order_id: int | None = None, return_id: int | None = None,
        receipt_id: int | None = None) -> dict:
    data, kind = read_photo(file)
    p = {"c": cid, "o": order_id, "r": return_id, "l": receipt_id}
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"photo:{order_id}:{return_id}:{receipt_id}"})
    if conn.execute(text("select count(*) from record_photos where company_id = :c and (order_id = :o or return_id = :r or receipt_id = :l)"), p).scalar() >= MOST:
        raise HTTPException(409, f"{MOST} photos are enough.")
    pid = conn.execute(text("""insert into record_photos (company_id, order_id, return_id, receipt_id, type, at, entered_by, source_tag) values (:c, :o, :r, :l, :k, :at, :u, :t) returning id"""),
                       p | {"k": kind, "at": at, "u": user_id, "t": tag}).scalar()
    blobs.put(conn, _key(cid, pid), data)
    return {"id": str(pid), "type": kind}


def of(conn, cid, order_ids=(), return_ids=(), receipt_ids=()) -> dict[tuple[str, int], list[dict]]:
    out: dict[tuple[str, int], list[dict]] = {}
    for r in conn.execute(text("select id, order_id, return_id, receipt_id, type from record_photos where company_id = :c and (order_id = any(:o) or return_id = any(:r) or receipt_id = any(:l)) order by id"),
                          {"c": cid, "o": list(order_ids), "r": list(return_ids), "l": list(receipt_ids)}):
        out.setdefault(("order", r.order_id) if r.order_id else ("return", r.return_id) if r.return_id else ("receipt", r.receipt_id), []).append({"id": str(r.id), "type": r.type})
    return out


def load(conn, cid, photo_id: int, dealer_id: int | None = None, shop_id: int | None = None) -> tuple[bytes, str]:
    """404 for a photo of another dealer or shop."""
    r = conn.execute(text("""select x.type from record_photos x left join orders o on o.id = x.order_id left join returns t on t.id = x.return_id left join lifting_receipts g on g.id = x.receipt_id
        where x.id = :i and x.company_id = :c and (cast(:d as int) is null or coalesce(o.dealer_id, t.dealer_id, g.dealer_id) = :d) and (cast(:s as bigint) is null or coalesce(o.shop_id, t.shop_id) = :s)"""),
                     {"i": photo_id, "c": cid, "d": dealer_id, "s": shop_id}).scalar()
    data = blobs.get(conn, _key(cid, photo_id)) if r else None
    if data is None:
        raise HTTPException(404, "Photo not found.")
    return bytes(data), r
