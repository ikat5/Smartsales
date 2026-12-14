"""F4 territories and daily beats: database rows for the plan, result files for the KPIs."""

import json
from datetime import date
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.db import models as m
from smartsales_api.schemas import beats as s
from smartsales_api.schemas.values import label_of, measured, snapshot, week
from smartsales_api.security.scope import Principal, scoped
from smartsales_api.services import results

DISTANCE = "beats (distance ESTIMATE: straight line x circuity)"


async def territories(
    session: AsyncSession,
    who: Principal,
    district: str | None,
    number: int,
    size: int,
    ids: list[UUID] | None = None,
) -> tuple[list[s.TerritoryOut], int]:
    stmt = scoped(m.Territory, who).join(m.District, m.District.id == m.Territory.district_id)
    if district:
        stmt = stmt.where(m.District.name == district)
    if ids is not None:
        stmt = stmt.where(m.Territory.id.in_(ids))
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    shops = (
        select(func.count()).where(m.TerritoryShop.territory_id == m.Territory.id)
        .scalar_subquery()
    )  # fmt: skip
    rows = await session.execute(
        stmt.outerjoin(m.Distributor, m.Distributor.id == m.Territory.distributor_id)
        .outerjoin(m.Salesman, m.Salesman.id == m.Territory.salesman_id)
        .with_only_columns(m.Territory.id, m.Territory.name, m.District.name, m.Distributor.code,
                           m.Salesman.name, shops, func.ST_AsGeoJSON(m.Territory.geom))
        .order_by(m.Territory.name).offset((number - 1) * size).limit(size)
    )  # fmt: skip
    items = [
        s.TerritoryOut(id=i, name=n, district=d, distributor=c, salesman=sm, shops=k,
                       area=json.loads(g) if g else None, label="SYNTHETIC")
        for i, n, d, c, sm, k, g in rows.all()
    ]  # fmt: skip
    return items, total


async def beats(
    session: AsyncSession,
    who: Principal,
    territory: UUID | None,
    salesman: UUID | None,
    day: date | None,
    number: int,
    size: int,
) -> tuple[list[s.BeatOut], int]:
    stmt = scoped(m.Beat, who).join(m.Territory, m.Territory.id == m.Beat.territory_id)
    if territory:
        stmt = stmt.where(m.Beat.territory_id == territory)
    if salesman:
        stmt = stmt.where(m.Beat.salesman_id == salesman)
    if day:
        stmt = stmt.where(m.Beat.visit_date == day)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = (
        await session.execute(
            stmt.outerjoin(m.Salesman, m.Salesman.id == m.Beat.salesman_id)
            .with_only_columns(m.Beat, m.Territory.name, m.Salesman.name)
            .order_by(m.Territory.name, m.Beat.visit_date)
            .offset((number - 1) * size).limit(size)
        )
    ).all()  # fmt: skip
    ids = [b.id for b, _, _ in rows]
    visits: dict[UUID, list[s.VisitOut]] = {i: [] for i in ids}
    found = await session.execute(
        select(m.BeatVisit.beat_id, m.BeatVisit.position, m.Shop.code, m.BeatVisit.arrival_min,
               m.BeatVisit.service_min)
        .join(m.Shop, m.Shop.id == m.BeatVisit.shop_id)
        .where(m.BeatVisit.tenant_id == who.tenant_id, m.BeatVisit.beat_id.in_(ids))
        .order_by(m.BeatVisit.beat_id, m.BeatVisit.position)
    )  # fmt: skip
    for beat_id, position, code, arrival, service in found.all():
        visits[beat_id].append(
            s.VisitOut(position=position, shop_code=code, arrival_min=arrival, service_min=service)
        )
    items = [
        s.BeatOut(
            id=b.id,
            territory=t,
            salesman=sm,
            visit_date=b.visit_date,
            used_fallback=b.used_fallback,
            visits=visits[b.id],
            distance=measured(
                b.distance_km, "km", "metric", snapshot(b.visit_date), "SYNTHETIC", DISTANCE
            ),
            duration=measured(
                b.duration_min, "minutes", "metric", snapshot(b.visit_date), "SYNTHETIC", "beats"
            ),
        )  # fmt: skip
        for b, t, sm in rows
    ]
    return items, total


async def first_week(session: AsyncSession, tenant_id: UUID) -> date:
    found = await session.scalar(
        select(func.min(m.Beat.visit_date)).where(m.Beat.tenant_id == tenant_id)
    )
    return found or date.today()


def metrics(tenant_id: UUID, start: date) -> list[s.CompareMetric]:
    table = results.frame(tenant_id, "beats", "metrics")
    if table is None:
        raise HTTPException(404, "The beat plan has not been run yet.")
    period = week(start)

    def one(r: dict[str, Any], column: str) -> Any:
        return measured(r[column], r["unit"], "metric", period, label_of(r["source_label"]),
                        f"beats:{column}")  # fmt: skip

    return [
        s.CompareMetric(metric=r["metric"], today=one(r, "today"), plan=one(r, "plan"))
        for r in table.to_dict("records")
    ]


async def deferred(
    session: AsyncSession, who: Principal, number: int, size: int
) -> tuple[list[s.DeferredVisit], int]:
    table = results.frame(who.tenant_id, "beats", "deferred")
    if table is None:
        raise HTTPException(404, "The beat plan has not been run yet.")
    if who.territory_ids is not None:
        names = set(
            await session.scalars(scoped(m.Territory, who).with_only_columns(m.Territory.name))
        )
        table = table[table["territory"].isin(names)]
    chunk = table.iloc[(number - 1) * size : number * size]
    items = [
        s.DeferredVisit(territory=r["territory"], weekday=int(r["day"]),
                        shop_code=r["shop_code"], reason=r["reason"], label="SYNTHETIC")
        for r in chunk.to_dict("records")
    ]  # fmt: skip
    return items, len(table)
