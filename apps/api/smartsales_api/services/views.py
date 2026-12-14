"""Read models for the frontend screens: overview, plan approvals and checklist, shops,
salesmen, territory detail and a salesman's day. Built only from stored data; nothing new is
estimated here."""

from datetime import date, timedelta
from typing import Any
from uuid import UUID

import pandas as pd
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.db import models as m
from smartsales_api.schemas import views as v
from smartsales_api.schemas.beats import TerritoryOut
from smartsales_api.schemas.values import Measured, label_of, measured, month
from smartsales_api.security.scope import Principal, scoped
from smartsales_api.services import beats, plans, results, targets


async def _count(session: AsyncSession, stmt: Any) -> int:
    return await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0


async def _forecast_trend(session: AsyncSession, who: Principal) -> list[Measured]:
    """Company total per month, normal weather. The nearest horizon wins when a month has two.
    p10/p90 are not summed: a sum of quantiles is not a quantile of the sum."""
    rows = await session.execute(
        select(m.Forecast.month, m.Forecast.horizon, func.sum(m.Forecast.p50),
               func.min(m.Forecast.unit), func.min(m.Forecast.source_label),
               func.min(m.Forecast.model_version))
        .where(m.Forecast.tenant_id == who.tenant_id, m.Forecast.scenario == "normal")
        .group_by(m.Forecast.month, m.Forecast.horizon)
        .order_by(m.Forecast.month, m.Forecast.horizon)
    )  # fmt: skip
    seen: set[date] = set()
    out = []
    for when, _, total, unit, label, model in rows.tuples().all():
        if when in seen:
            continue
        seen.add(when)
        out.append(measured(total, unit, "forecast_demand", month(when), label, model))
    return out


async def overview(session: AsyncSession, who: Principal) -> v.Overview:
    plan = await plans.current(session, who.tenant_id)
    kpis = None
    if plan is not None and results.plan_file(plan.id).exists():
        kpis = targets.kpis(await targets.table(session, who, plan.id), plan.id)
    trend = await _forecast_trend(session, who) if "forecast.view" in who.permissions else []
    try:
        deferred = (await beats.deferred(session, who, 1, 1))[1]
    except HTTPException:  # the beat plan has not been run
        deferred = 0
    pending = select(m.PlanVersion.id).where(
        m.PlanVersion.tenant_id == who.tenant_id, m.PlanVersion.status == "pending_approval"
    )
    review = select(m.ManualReview.id).where(m.ManualReview.tenant_id == who.tenant_id)
    return v.Overview(
        plan_id=plan.id if plan else None,
        plan_name=plan.name if plan else None,
        plan_status=plan.status if plan else None,
        total_target=kpis.total_units if kpis else None,
        shops_with_target=kpis.shops_with_target if kpis else 0,
        overrides=kpis.overrides if kpis else 0,
        flagged_salesmen=kpis.flagged_salesmen if kpis else 0,
        forecast_plan_month=next(
            (f for f in trend if plan and f.period.start == plan.period), None
        ),
        forecast_trend=trend,
        deferred_visits=deferred,
        plans_awaiting_approval=await _count(session, pending),
        manual_review_rows=await _count(session, review) if "data.view" in who.permissions else 0,
    )


async def approvals(session: AsyncSession, who: Principal, plan_id: UUID) -> list[v.ApprovalOut]:
    await targets.plan(session, who, plan_id)
    rows = await session.scalars(
        select(m.AuditLog)
        .where(m.AuditLog.tenant_id == who.tenant_id, m.AuditLog.entity_type == "plan",
               m.AuditLog.entity_id == str(plan_id), m.AuditLog.action.startswith("plan."))
        .order_by(m.AuditLog.at, m.AuditLog.id)
    )  # fmt: skip
    return [
        v.ApprovalOut(
            id=r.id,
            action=r.action.removeprefix("plan."),
            actor_name=r.actor_name,
            actor_role=r.actor_role,
            reason=r.reason,
            at=r.at,
            from_status=(r.before or {}).get("status"),
            to_status=(r.after or {}).get("status"),
        )  # fmt: skip
        for r in rows
    ]


async def checklist(session: AsyncSession, who: Principal, plan_id: UUID) -> list[v.ChecklistItem]:
    await targets.plan(session, who, plan_id)
    review = select(m.ManualReview.id).where(m.ManualReview.tenant_id == who.tenant_id)
    open_rows = await _count(session, review)
    if not results.plan_file(plan_id).exists():
        return [
            v.ChecklistItem(key="targets_ready", ok=False, count=0),
            v.ChecklistItem(key="manual_review", ok=open_rows == 0, count=open_rows),
        ]
    frame = await targets.table(session, who, plan_id)
    kpis = targets.kpis(frame, plan_id)
    reason = frame.loc[frame["manual_override"] != 0, "override_reason"]
    no_reason = int((reason.isna() | (reason.astype(str).str.strip() == "")).sum())
    return [
        v.ChecklistItem(key="targets_ready", ok=kpis.shops_with_target > 0,
                        count=kpis.shops_with_target),
        v.ChecklistItem(key="overrides_have_reason", ok=no_reason == 0, count=no_reason),
        v.ChecklistItem(key="flagged_salesmen", ok=kpis.flagged_salesmen == 0,
                        count=kpis.flagged_salesmen),
        v.ChecklistItem(key="manual_review", ok=open_rows == 0, count=open_rows),
    ]  # fmt: skip


def _shop_query(who: Principal) -> Any:
    territory = (
        select(m.TerritoryShop.territory_id).where(m.TerritoryShop.shop_id == m.Shop.id)
        .limit(1).scalar_subquery()
    )  # fmt: skip
    return (
        scoped(m.Shop, who)
        .join(m.District, m.District.id == m.Shop.district_id)
        .outerjoin(m.Distributor, m.Distributor.id == m.Shop.distributor_id)
        .add_columns(m.District.name, m.Distributor.code, territory.label("territory_id"),
                     func.ST_Y(m.Shop.geom), func.ST_X(m.Shop.geom))
    )  # fmt: skip


async def _shops(session: AsyncSession, rows: list[Any]) -> list[v.ShopOut]:
    ids = {r[3] for r in rows if r[3]}
    found = await session.execute(
        select(m.Territory.id, m.Territory.name).where(m.Territory.id.in_(ids))
    )
    names = dict(found.tuples().all())
    return [
        v.ShopOut(
            id=shop.id,
            code=shop.code,
            district=district,
            distributor=code,
            shop_type=shop.shop_type,
            importance=shop.importance,
            visits_per_month=shop.visits_per_month,
            gps_quality=shop.gps_quality,
            location=v.LatLng(lat=lat, lng=lng) if lat is not None else None,
            territory_id=territory,
            territory=names.get(territory) if territory else None,
            label=label_of(shop.source_label),
        )  # fmt: skip
        for shop, district, code, territory, lat, lng in rows
    ]


async def shops(
    session: AsyncSession, who: Principal, filters: dict[str, Any], number: int, size: int
) -> tuple[list[v.ShopOut], int]:
    stmt = _shop_query(who)
    if filters.get("territory"):
        inside = select(m.TerritoryShop.shop_id).where(
            m.TerritoryShop.territory_id == filters["territory"]
        )
        stmt = stmt.where(m.Shop.id.in_(inside))
    if filters.get("district"):
        stmt = stmt.where(m.District.name == filters["district"])
    if filters.get("q"):
        stmt = stmt.where(m.Shop.code.ilike(f"%{filters['q']}%"))
    total = await _count(session, stmt)
    rows = await session.execute(stmt.order_by(m.Shop.code).offset((number - 1) * size).limit(size))
    return await _shops(session, list(rows.all())), total


async def shop(session: AsyncSession, who: Principal, shop_id: UUID) -> v.ShopOut:
    rows = list((await session.execute(_shop_query(who).where(m.Shop.id == shop_id))).all())
    if not rows:
        raise HTTPException(404, "No such shop.")
    return (await _shops(session, rows))[0]


async def territory(session: AsyncSession, who: Principal, territory_id: UUID) -> TerritoryOut:
    items, _ = await beats.territories(session, who, None, 1, 1, ids=[territory_id])
    if not items:
        raise HTTPException(404, "No such territory.")
    return items[0]


async def salesmen(
    session: AsyncSession, who: Principal, number: int, size: int
) -> tuple[list[v.SalesmanOut], int]:
    stmt = scoped(m.Salesman, who).outerjoin(
        m.Distributor, m.Distributor.id == m.Salesman.distributor_id
    )
    total = await _count(session, stmt)
    rows = (
        await session.execute(
            stmt.add_columns(m.Distributor.code).order_by(m.Salesman.name)
            .offset((number - 1) * size).limit(size)
        )
    ).tuples().all()  # fmt: skip
    owned = await session.execute(
        select(m.Territory.salesman_id, m.Territory.id).where(
            m.Territory.salesman_id.in_([s.id for s, _ in rows])
        )
    )
    by_salesman: dict[UUID, list[UUID]] = {}
    for salesman_id, territory_id in owned.tuples().all():
        if salesman_id is not None:
            by_salesman.setdefault(salesman_id, []).append(territory_id)
    every = [t for ts in by_salesman.values() for t in ts]
    found, _ = await beats.territories(session, who, None, 1, max(len(every), 1), ids=every)
    by_id = {t.id: t for t in found}
    items = [
        v.SalesmanOut(
            id=s.id,
            name=s.name,
            distributor=code,
            label=label_of(s.source_label),
            territories=[by_id[t] for t in by_salesman.get(s.id, []) if t in by_id],
        )  # fmt: skip
        for s, code in rows
    ]
    return items, total


async def today(session: AsyncSession, who: Principal) -> v.TodayOut:
    """The signed-in salesman's day. The beat plan covers one week, so today maps to the same
    weekday of that week."""
    salesman = await session.scalar(
        select(m.Salesman).where(
            m.Salesman.tenant_id == who.tenant_id, m.Salesman.user_id == who.user_id
        )
    )
    if salesman is None:
        raise HTTPException(404, "This account is not linked to a salesman.")
    owned = list(
        await session.scalars(select(m.Territory.id).where(m.Territory.salesman_id == salesman.id))
    )
    territories, _ = await beats.territories(session, who, None, 1, 50, ids=owned)
    day = date.today()
    start = await beats.first_week(session, who.tenant_id)
    planned = start + timedelta(days=(day.weekday() - start.weekday()) % 7)
    found, _ = await beats.beats(session, who, None, salesman.id, planned, 1, 1)
    plan = await plans.current(session, who.tenant_id)
    target = None
    if plan is not None and results.plan_file(plan.id).exists():
        frame = await targets.table(session, who, plan.id)
        mine = frame[frame["salesman"].isin({t.name for t in territories})]
        if not mine.empty:
            when = pd.Timestamp(mine["month"].iat[0]).date()
            target = measured(
                mine["final"].sum(), mine["unit"].iat[0], "approved_target", month(when),
                mine["source_label"].iat[0], f"plan:{plan.id}",
            )  # fmt: skip
    note = None if planned == day else f"Beat shown from the planned week ({planned.isoformat()})."
    return v.TodayOut(
        date=day, salesman=salesman.name, territories=territories,
        beat=found[0] if found else None, month_target=target, note=note,
    )  # fmt: skip
