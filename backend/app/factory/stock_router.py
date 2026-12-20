"""Lane A3 endpoints: company stock ledger, delivery rate, and stock adjustments."""
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.clock import today
from app.db import get_engine
from app.factory.stock_ledger import compute_ledger, ledger_to_csv
from app.report_frame import DEFAULT_DAYS
from app.security import CompanyCtx, company_for, writable_company

router = APIRouter(prefix="/stock", tags=["factory"])

_STOCK_ROLES = company_for("company_user", "production")
_MGMT_ROLE = company_for("company_user")


def _writable_stock_role(c: CompanyCtx = Depends(_STOCK_ROLES)) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only. Ask an admin for your own company to add data.")
    return c


class StockAdjustmentIn(BaseModel):
    day: date
    product_id: int = Field(gt=0)
    kind: Literal["opening", "damaged", "count"]
    cartons: float = Field(ge=0, allow_inf_nan=False)
    note: str | None = Field(default=None, max_length=500)


def _fetch_products(conn, company_id) -> list[dict]:
    rows = conn.execute(
        text("""select id, sku, name, case_size, source_tag
                from products
                where company_id = :cid
                order by name, sku, id"""),
        {"cid": company_id},
    ).mappings().all()
    return [dict(r) for r in rows]


def _fetch_movements(conn, company_id, date_to: date) -> list[dict]:
    params = {"cid": company_id, "date_to": date_to}
    movements: list[dict] = []

    for r in conn.execute(
        text("""select pd.day, po.product_id, po.cartons as qty, po.source_tag
                from production_outputs po
                join production_days pd on pd.id = po.production_day_id and pd.company_id = po.company_id
                where po.company_id = :cid and pd.day <= :date_to
                order by pd.day, po.product_id"""),
        params,
    ).mappings():
        movements.append({"day": r["day"], "product_id": r["product_id"], "kind": "produced",
                          "qty": float(r["qty"]), "source_tag": r["source_tag"]})

    for r in conn.execute(
        text("""select day, product_id, cartons as qty, source_tag
                from liftings
                where company_id = :cid and day <= :date_to
                order by day, id"""),
        params,
    ).mappings():
        movements.append({"day": r["day"], "product_id": r["product_id"], "kind": "sold",
                          "qty": float(r["qty"]), "source_tag": r["source_tag"]})

    for r in conn.execute(
        text("""select day, product_id, qty, source_tag
                from returns
                where company_id = :cid and day <= :date_to
                order by day, id"""),
        params,
    ).mappings():
        movements.append({"day": r["day"], "product_id": r["product_id"], "kind": "returned",
                          "qty": float(r["qty"]), "source_tag": r["source_tag"]})

    for r in conn.execute(
        text("""select day, product_id, kind, cartons as qty, source_tag
                from stock_adjustments
                where company_id = :cid and day <= :date_to
                order by day, id"""),
        params,
    ).mappings():
        movements.append({"day": r["day"], "product_id": r["product_id"], "kind": r["kind"],
                          "qty": float(r["qty"]), "source_tag": r["source_tag"]})

    return movements


@router.get("/ledger")
def get_stock_ledger(
    date_from: date | None = None,
    date_to: date | None = None,
    q: str = Query("", max_length=100),
    format: Literal["json", "csv"] = "json",
    now: date = Depends(today),
    c: CompanyCtx = Depends(_MGMT_ROLE),
):
    end = date_to or (max(now, date_from) if date_from else now)
    start = date_from or end - timedelta(days=DEFAULT_DAYS - 1)

    with get_engine().connect() as conn:
        products = _fetch_products(conn, c.id)
        movements = _fetch_movements(conn, c.id, end)

    ledger = compute_ledger(products, movements, start, end, q=q)
    if format == "csv":
        name = f"company-stock_{start}_{end}.csv"
        return Response(
            ledger_to_csv(ledger["summary"]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )

    return {
        "date_from": start.isoformat(),
        "date_to": end.isoformat(),
        "summary": ledger["summary"],
        "daily": ledger["daily"],
        "totals": ledger["totals"],
        "warnings": ledger["warnings"],
        "products": [
            {"id": p["id"], "sku": p["sku"], "name": p["name"], "case_size": p["case_size"]}
            for p in products
        ],
    }


@router.get("/adjustments")
def list_stock_adjustments(
    limit: int = Query(50, ge=1, le=200),
    product_id: int | None = Query(None, gt=0),
    kind: Literal["opening", "damaged", "count"] | None = None,
    c: CompanyCtx = Depends(_STOCK_ROLES),
):
    filters = ["sa.company_id = :cid"]
    params: dict = {"cid": c.id, "limit": limit}
    if product_id is not None:
        filters.append("sa.product_id = :pid")
        params["pid"] = product_id
    if kind is not None:
        filters.append("sa.kind = :kind")
        params["kind"] = kind

    where = " and ".join(filters)
    with get_engine().connect() as conn:
        rows = conn.execute(
            text(f"""select sa.id, sa.day, sa.product_id, p.sku, p.name as product,
                            sa.kind, sa.cartons, sa.note, sa.source_tag
                     from stock_adjustments sa
                     join products p on p.id = sa.product_id and p.company_id = sa.company_id
                     where {where}
                     order by sa.day desc, sa.id desc
                     limit :limit"""),
            params,
        ).mappings().all()
        products = _fetch_products(conn, c.id)

    return {
        "items": [
            {
                "id": r["id"],
                "day": r["day"].isoformat(),
                "product_id": r["product_id"],
                "sku": r["sku"],
                "product": r["product"],
                "kind": r["kind"],
                "cartons": float(r["cartons"]),
                "note": r["note"],
                "source_tag": r["source_tag"],
            }
            for r in rows
        ],
        "products": [
            {"id": p["id"], "sku": p["sku"], "name": p["name"], "case_size": p["case_size"]}
            for p in products
        ],
    }


@router.post("/adjustments", status_code=201)
def create_stock_adjustment(
    body: StockAdjustmentIn,
    c: CompanyCtx = Depends(_writable_stock_role),
):
    note = body.note.strip() if body.note and body.note.strip() else None
    with get_engine().begin() as conn:
        prod = conn.execute(
            text("select id, sku, name from products where id = :pid and company_id = :cid"),
            {"pid": body.product_id, "cid": c.id},
        ).mappings().first()
        if prod is None:
            raise HTTPException(404, "Product not found.")
        row = conn.execute(
            text("""insert into stock_adjustments (company_id, day, product_id, kind, cartons, note, source_tag)
                    values (:cid, :day, :pid, :kind, :cartons, :note, 'real')
                    returning id, day, product_id, kind, cartons, note, source_tag"""),
            {
                "cid": c.id,
                "day": body.day,
                "pid": body.product_id,
                "kind": body.kind,
                "cartons": body.cartons,
                "note": note,
            },
        ).mappings().first()

    return {
        "id": row["id"],
        "day": row["day"].isoformat(),
        "product_id": row["product_id"],
        "sku": prod["sku"],
        "product": prod["name"],
        "kind": row["kind"],
        "cartons": float(row["cartons"]),
        "note": row["note"],
        "source_tag": row["source_tag"],
    }


@router.delete("/adjustments/{adj_id}")
def delete_stock_adjustment(
    adj_id: int,
    c: CompanyCtx = Depends(writable_company),
):
    with get_engine().begin() as conn:
        deleted = conn.execute(
            text("delete from stock_adjustments where id = :id and company_id = :cid returning id"),
            {"id": adj_id, "cid": c.id},
        ).scalar()
    if deleted is None:
        raise HTTPException(404, "Stock adjustment not found.")
    return {"deleted": deleted}
