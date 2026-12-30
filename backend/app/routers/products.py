"""Product CRUD. Every statement filters by the caller's company id."""
import json
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.clock import now, today
from app.db import get_engine
from app.models import SOURCE_TAGS
from app.security import CompanyCtx, company, writable_company
from app.trade import prices

router = APIRouter(prefix="/products", tags=["products"])
COLS = "id, sku, name, category, pack_type, mrp, ptr, cogs, case_size, weight_g, brand, subcategory, launched_on, attrs, source_tag"


class ProductIn(BaseModel):
    sku: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    category: str | None = Field(None, max_length=64)
    pack_type: str | None = Field(None, max_length=16)
    mrp: float | None = Field(None, ge=0, description="BDT per unit, retail price")
    ptr: float | None = Field(None, ge=0, description="BDT per unit, price to retailer")
    cogs: float | None = Field(None, ge=0, description="BDT per unit")
    case_size: int | None = Field(None, gt=0)
    weight_g: float | None = Field(None, gt=0)
    brand: str | None = Field(None, max_length=64)
    subcategory: str | None = Field(None, max_length=64)
    launched_on: date | None = None
    attrs: dict = Field(default_factory=dict)
    source_tag: Literal[SOURCE_TAGS] = "real"

    @model_validator(mode="after")
    def _ptr_not_above_mrp(self):
        if self.mrp is not None and self.ptr is not None and self.ptr > self.mrp:
            raise ValueError("ptr (price to retailer) cannot be above mrp")
        return self


class ProductOut(ProductIn):
    id: int


def _params(body: ProductIn, cid) -> dict:
    return {**body.model_dump(), "attrs": json.dumps(body.attrs), "cid": cid}


def _one(conn, cid, pid) -> ProductOut:
    r = conn.execute(text(f"select {COLS} from products where company_id = :cid and id = :id"),
                     {"cid": cid, "id": pid}).mappings().first()
    if r is None:
        raise HTTPException(404, "Product not found.")
    return ProductOut.model_validate(dict(r))


@router.get("", response_model=list[ProductOut])
def list_products(c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        rows = conn.execute(text(f"select {COLS} from products where company_id = :cid order by sku"),
                            {"cid": c.id}).mappings().all()
    return [ProductOut.model_validate(dict(r)) for r in rows]


@router.get("/{pid}", response_model=ProductOut)
def get_product(pid: int, c: CompanyCtx = Depends(company)):
    with get_engine().connect() as conn:
        return _one(conn, c.id, pid)


@router.post("", response_model=ProductOut, status_code=201)
def create_product(body: ProductIn, c: CompanyCtx = Depends(writable_company)):
    try:
        with get_engine().begin() as conn:
            pid = conn.execute(text("""insert into products (company_id, sku, name, category, pack_type, mrp, ptr, cogs,
                                       case_size, weight_g, brand, subcategory, launched_on, attrs, source_tag) values (:cid, :sku, :name, :category,
                                       :pack_type, :mrp, :ptr, :cogs, :case_size, :weight_g, :brand, :subcategory, :launched_on, cast(:attrs as jsonb),
                                       :source_tag) returning id"""), _params(body, c.id)).scalar()
            return _one(conn, c.id, pid)
    except IntegrityError:
        raise HTTPException(409, f"SKU {body.sku} already exists.")


@router.put("/{pid}", response_model=ProductOut)
def update_product(pid: int, body: ProductIn, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    try:
        with get_engine().begin() as conn:
            prices.apply_due(conn, c.id, today(at), at)
            before = prices.current(conn, c.id)
            n = conn.execute(text("""update products set sku=:sku, name=:name, category=:category, pack_type=:pack_type,
                                     mrp=:mrp, ptr=:ptr, cogs=:cogs, case_size=:case_size, weight_g=:weight_g,
                                     brand=coalesce(:brand, brand), subcategory=coalesce(:subcategory, subcategory), launched_on=coalesce(:launched_on, launched_on),
                                     attrs=(case when attrs ? 'picture' then jsonb_build_object('picture', attrs->'picture') else '{}'::jsonb end) || cast(:attrs as jsonb), source_tag=:source_tag
                                     where company_id = :cid and id = :id"""), {**_params(body, c.id), "id": pid}).rowcount
            if not n:
                raise HTTPException(404, "Product not found.")
            prices.record(conn, c.id, before, today(at), at, c.principal.user_id, body.source_tag)
            return _one(conn, c.id, pid)
    except IntegrityError:
        raise HTTPException(409, f"SKU {body.sku} already exists.")


@router.delete("/{pid}", status_code=204)
def delete_product(pid: int, c: CompanyCtx = Depends(writable_company)):
    """Deleting a product also deletes its sales and stock rows (FK cascade)."""
    with get_engine().begin() as conn:
        if conn.execute(text("select 1 from order_lines where company_id = :c and product_id = :p union all select 1 from order_line_snapshots where company_id = :c and product_id = :p limit 1"), {"c": c.id, "p": pid}).scalar():
            raise HTTPException(409, "Shops ordered this product, so it stays in the books. Stop selling it instead.")
        if not conn.execute(text("delete from products where company_id = :cid and id = :id"),
                            {"cid": c.id, "id": pid}).rowcount:
            raise HTTPException(404, "Product not found.")
    return Response(status_code=204)
