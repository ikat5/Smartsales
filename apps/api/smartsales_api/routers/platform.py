"""Platform: configuration, dataset catalogue, products, parameters, audit log."""

from datetime import date
from typing import Annotated, get_args

import yaml
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select

from smartsales_api.db import models as m
from smartsales_api.deps import PrincipalDep, SessionDep, require
from smartsales_api.schemas.common import PROBLEMS, Page
from smartsales_api.schemas.platform import (
    AppConfig,
    AuditEntry,
    Dataset,
    ModelVersion,
    ParameterOut,
    ParameterUpdate,
    ProductOut,
)
from smartsales_api.schemas.values import NumberType, SourceLabel, measured, snapshot
from smartsales_api.security.scope import Principal, scoped
from smartsales_api.services import audit, plans
from smartsales_api.settings import ROOT

router = APIRouter(tags=["platform"], responses=PROBLEMS)
EDITORS = {"owner", "manager", "admin"}


@router.get("/config")
async def get_config(who: PrincipalDep, session: SessionDep) -> AppConfig:
    rows = await session.scalars(select(m.ModelRegistry).where(m.ModelRegistry.is_active))
    plan = await plans.current(session, who.tenant_id)
    districts = await session.scalars(
        select(m.District.name)
        .join(m.Shop, m.Shop.district_id == m.District.id)
        .where(m.Shop.tenant_id == who.tenant_id)
        .distinct()
        .order_by(m.District.name)
    )
    return AppConfig(
        business_date=date.today(),
        current_plan_id=plan.id if plan else None,
        districts=list(districts),
        timezone="Asia/Dhaka",
        source_labels=list(get_args(SourceLabel)),
        number_types=list(get_args(NumberType)),
        models=[ModelVersion(name=r.name, version=r.version, licence=r.licence) for r in rows],
    )


@router.get("/datasets")
async def list_datasets(who: PrincipalDep) -> list[Dataset]:
    entries = yaml.safe_load((ROOT / "data" / "reference" / "datasets.yaml").read_text())
    return [Dataset(**entry) for entry in entries]


@router.get("/products")
async def list_products(
    who: PrincipalDep,
    session: SessionDep,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=200, alias="pageSize"),
) -> Page[ProductOut]:
    stmt = scoped(m.Product, who)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = await session.scalars(
        stmt.order_by(m.Product.sku_no).offset((page - 1) * page_size).limit(page_size)
    )
    items = [
        ProductOut(
            id=p.id,
            sku_no=p.sku_no,
            name=p.name,
            category=p.category,
            pack_size=p.pack_size,
            units_per_carton=p.units_per_carton,
            shelf_life_months=p.shelf_life_months,
            price=measured(
                p.price_bdt,
                "BDT per piece",
                "parameter",
                snapshot(),
                p.source_label,
                "demo_products.csv",
            ),
        )  # fmt: skip
        for p in rows
    ]
    return Page(items=items, total=total, page=page, page_size=page_size)


def _parameter(p: m.Parameter) -> ParameterOut:
    label = "ASSUMPTION" if p.tag == "ASSUMPTION" else "PUBLIC_DATASET"
    return ParameterOut(
        key=p.key, tag=p.tag, source_text=p.source, editable=p.editable, updated_at=p.updated_at,
        value=measured(p.value["v"], p.unit, "parameter", snapshot(p.updated_at.date()), label,
                       f"parameters:{p.key}"),
    )  # fmt: skip


@router.get("/parameters")
async def list_parameters(
    who: Annotated[Principal, Depends(require("data.view"))], session: SessionDep
) -> list[ParameterOut]:
    rows = await session.scalars(
        select(m.Parameter).where(m.Parameter.tenant_id == who.tenant_id).order_by(m.Parameter.key)
    )
    return [_parameter(p) for p in rows]


@router.patch("/parameters/{key}")
async def update_parameter(
    key: str, body: ParameterUpdate, who: PrincipalDep, session: SessionDep
) -> ParameterOut:
    """Managers and admins only. An edited value is no longer VERIFIED: it becomes an
    ASSUMPTION that names who changed it and why."""
    if not EDITORS & set(who.roles):
        raise HTTPException(403, "Only managers and admins can change parameters.")
    row = await session.scalar(
        select(m.Parameter)
        .where(m.Parameter.tenant_id == who.tenant_id, m.Parameter.key == key)
        .with_for_update()
    )
    if row is None:
        raise HTTPException(404, "No such parameter.")
    if not row.editable:
        raise HTTPException(409, "This parameter cannot be changed.")
    before = {"value": row.value["v"], "tag": row.tag, "source": row.source}
    row.value = {"v": body.value}
    if before["value"] != body.value:
        row.tag, row.source = "ASSUMPTION", f"changed by {who.name}: {body.reason}"
    row.updated_at = await session.scalar(select(func.now()))  # type: ignore[assignment]
    audit.record(
        session, who, "parameter.update", "parameter", key, body.reason, before,
        {"value": body.value, "tag": row.tag, "source": row.source},
    )  # fmt: skip
    await session.commit()
    return _parameter(row)


@router.get("/audit")
async def list_audit(
    who: Annotated[Principal, Depends(require("audit.view"))],
    session: SessionDep,
    entity_type: str | None = Query(None, alias="entityType"),
    entity_id: str | None = Query(None, alias="entityId"),
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=200, alias="pageSize"),
) -> Page[AuditEntry]:
    rows, total = await audit.page(session, who.tenant_id, page, page_size, entity_type, entity_id)
    items = [AuditEntry.model_validate(r) for r in rows]
    return Page(items=items, total=total, page=page, page_size=page_size)
