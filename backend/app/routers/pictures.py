"""One picture for each product and each shop. The company adds product pictures; a salesman or the dealer adds the picture of a shop.

`picture` in the answers of other endpoints is the path of the picture with its version, so a phone keeps it until it changes."""
import secrets

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from sqlalchemy import text

from app import blobs
from app.db import get_engine
from app.security import CompanyCtx, company_for, writable_company
from app.shops.store import photo_key, read_photo

router = APIRouter(prefix="/pictures", tags=["pictures"])
ANYONE = Depends(company_for("company_user", "dealer", "sr", "shop"))


def _key(cid, what: str, row_id: int) -> str:
    return f"shopfiles/{cid}/pictures/{what}/{row_id}"  # below the folder that goes with the company's data


def _answer(data: bytes | None, kind: str) -> Response:
    if data is None:
        raise HTTPException(404, "Picture not found.")
    return Response(bytes(data), media_type=kind, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=2592000"})


def _save(conn, cid, table: str, row_id: int, file: UploadFile) -> dict:
    data, kind = read_photo(file)
    v = secrets.token_hex(4)
    conn.execute(text(f"""update {table} set attrs = coalesce(attrs, '{{}}'::jsonb) || jsonb_build_object('picture', jsonb_build_object('v', cast(:v as text), 'type', cast(:k as text)))
        where id = :i and company_id = :c"""), {"v": v, "k": kind, "i": row_id, "c": cid})  # `table` is one of our two names
    blobs.put(conn, _key(cid, table, row_id), data)
    return {"picture": f"/pictures/{table}/{row_id}?v={v}"}


@router.put("/products/{product_id}")
def set_product_picture(product_id: int, photo: UploadFile = File(...), c: CompanyCtx = Depends(writable_company)):
    with get_engine().begin() as conn:
        if not conn.execute(text("select 1 from products where id = :i and company_id = :c"), {"i": product_id, "c": c.id}).scalar():
            raise HTTPException(404, "Product not found.")
        return _save(conn, c.id, "products", product_id, photo)


@router.get("/products/{product_id}")
def product_picture(product_id: int, c: CompanyCtx = ANYONE):
    with get_engine().connect() as conn:
        kind = conn.execute(text("select attrs->'picture'->>'type' from products where id = :i and company_id = :c"), {"i": product_id, "c": c.id}).scalar()
        return _answer(blobs.get(conn, _key(c.id, "products", product_id)) if kind else None, kind or "")


def _shop(conn, c: CompanyCtx, shop_id: int):
    """404 for a shop of another company, dealer or owner."""
    p = c.principal
    r = conn.execute(text("""select s.id, s.attrs->'picture'->>'type' as kind from shops s where s.id = :i and s.company_id = :c and (cast(:own as bigint) is null or s.id = :own)
        and (cast(:d as int) is null or exists (select 1 from route_shops rs join routes r on r.id = rs.route_id join markets m on m.id = r.market_id where rs.shop_id = s.id and m.dealer_id = :d))"""),
                     {"i": shop_id, "c": c.id, "own": p.shop_id if p.role == "shop" else None, "d": _dealer(conn, p)}).first()
    if r is None:
        raise HTTPException(404, "Shop not found.")
    return r


def _dealer(conn, p) -> int | None:
    if p.role == "dealer":
        return p.dealer_id
    return conn.execute(text("select dealer_id from salesmen where id = :s"), {"s": p.salesman_id}).scalar() if p.role == "sr" else None


@router.put("/shops/{shop_id}")
def set_shop_picture(shop_id: int, photo: UploadFile = File(...), c: CompanyCtx = Depends(company_for("company_user", "dealer", "sr"))):
    if c.is_demo and c.principal.role == "company_user":
        raise HTTPException(403, "The demo company is read-only.")
    with get_engine().begin() as conn:
        _shop(conn, c, shop_id)
        return _save(conn, c.id, "shops", shop_id, photo)


@router.get("/shops/{shop_id}")
def shop_picture(shop_id: int, c: CompanyCtx = ANYONE):
    with get_engine().connect() as conn:
        r = _shop(conn, c, shop_id)
        if r.kind:
            return _answer(blobs.get(conn, _key(c.id, "shops", shop_id)), r.kind)
        a = conn.execute(text("select id, photos->0 as p from shop_applications where shop_id = :s and company_id = :c and jsonb_array_length(photos) > 0 order by id desc limit 1"),
                         {"s": shop_id, "c": c.id}).first()
        return _answer(blobs.get(conn, photo_key(c.id, a.id, a.p["id"])) if a else None, a.p["type"] if a else "")
