"""Screens built from stored data: overview, a salesman's day, shops, salesmen, one territory."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from smartsales_api.deps import SessionDep, require
from smartsales_api.schemas.beats import TerritoryOut
from smartsales_api.schemas.common import PROBLEMS, Page
from smartsales_api.schemas.views import Overview, SalesmanOut, ShopOut, TodayOut
from smartsales_api.security.scope import Principal
from smartsales_api.services import views

router = APIRouter(tags=["views"], responses=PROBLEMS)
TargetViewer = Annotated[Principal, Depends(require("target.view"))]
FieldViewer = Annotated[Principal, Depends(require("territory.view"))]


@router.get("/reports/overview")
async def overview(who: TargetViewer, session: SessionDep) -> Overview:
    return await views.overview(session, who)


@router.get("/me/today")
async def my_today(who: FieldViewer, session: SessionDep) -> TodayOut:
    return await views.today(session, who)


@router.get("/shops")
async def list_shops(
    who: FieldViewer,
    session: SessionDep,
    territory: UUID | None = None,
    district: str | None = Query(None, max_length=80),
    q: str | None = Query(None, max_length=80),
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=200, alias="pageSize"),
) -> Page[ShopOut]:
    filters = {"territory": territory, "district": district, "q": q}
    items, total = await views.shops(session, who, filters, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/shops/{shop_id}")
async def get_shop(shop_id: UUID, who: FieldViewer, session: SessionDep) -> ShopOut:
    return await views.shop(session, who, shop_id)


@router.get("/salesmen")
async def list_salesmen(
    who: FieldViewer,
    session: SessionDep,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=200, alias="pageSize"),
) -> Page[SalesmanOut]:
    items, total = await views.salesmen(session, who, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/territories/{territory_id}")
async def get_territory(territory_id: UUID, who: FieldViewer, session: SessionDep) -> TerritoryOut:
    return await views.territory(session, who, territory_id)
