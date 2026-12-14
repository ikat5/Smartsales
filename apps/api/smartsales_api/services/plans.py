"""Plan versions: create, copy, and the approval steps draft -> pending_approval -> approved ->
published (the previous published version becomes superseded)."""

import dataclasses
from uuid import UUID

import pandas as pd
from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales.targets import draft
from smartsales_api.db import models as m
from smartsales_api.schemas.plans import PlanOut
from smartsales_api.security.scope import Principal, scoped
from smartsales_api.services import audit, results, targets
from smartsales_api.services.parameters import TENANT
from smartsales_api.settings import ROOT

# action: (permission, allowed from, to)
STEPS: dict[str, tuple[str, tuple[str, ...], str]] = {
    "submit": ("target.override", ("draft",), "pending_approval"),
    "reject": ("plan.approve", ("pending_approval",), "draft"),
    "approve": ("plan.approve", ("pending_approval",), "approved"),
    "publish": ("plan.publish", ("approved",), "published"),
}


def out(row: m.PlanVersion) -> PlanOut:
    return PlanOut(
        id=row.id, name=row.name, period=row.period, status=row.status, etag=row.etag,
        parent_id=row.parent_id, created_at=row.created_at, updated_at=row.updated_at,
        has_targets=results.plan_file(row.id).exists(),
    )  # fmt: skip


async def page(
    session: AsyncSession, who: Principal, number: int, size: int
) -> tuple[list[PlanOut], int]:
    stmt = scoped(m.PlanVersion, who)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = await session.scalars(
        stmt.order_by(m.PlanVersion.created_at.desc()).offset((number - 1) * size).limit(size)
    )
    return [out(r) for r in rows], total


async def create(
    session: AsyncSession, who: Principal, name: str, parent_id: UUID | None, action: str
) -> m.PlanVersion:
    """A new draft. With a parent, its targets (overrides included) are copied."""
    period = pd.Timestamp.today().normalize().replace(day=1).date()
    frame = None
    if parent_id is not None:
        parent = await targets.plan(session, who, parent_id)
        period = parent.period
        everyone = dataclasses.replace(who, territory_ids=None)  # a copy keeps every shop
        frame = await targets.table(session, everyone, parent_id)
    row = m.PlanVersion(
        tenant_id=who.tenant_id, name=name, period=period, created_by=who.user_id,
        parent_id=parent_id,
    )  # fmt: skip
    session.add(row)
    await session.flush()
    if frame is not None:
        draft.write_plan(ROOT, row.id, frame.drop(columns=["target_id", "etag"]))
    audit.record(session, who, action, "plan", str(row.id), None, None,
                 {"name": name, "parent": str(parent_id) if parent_id else None})  # fmt: skip
    await session.commit()
    await session.refresh(row)
    return row


async def move(
    session: AsyncSession, who: Principal, plan_id: UUID, action: str, reason: str
) -> m.PlanVersion:
    permission, sources, target = STEPS[action]
    if permission not in who.permissions:
        raise HTTPException(403, f"You need the {permission} permission.")
    row = await session.scalar(
        scoped(m.PlanVersion, who).where(m.PlanVersion.id == plan_id).with_for_update()
    )
    if row is None:
        raise HTTPException(404, "No such plan version.")
    if row.status not in sources:
        raise HTTPException(409, f"A {row.status} plan cannot be {action}ed.")
    if action in ("submit", "approve", "publish") and not results.plan_file(row.id).exists():
        raise HTTPException(409, "This plan has no targets yet.")
    before = row.status
    if action == "publish":
        await session.execute(
            update(m.PlanVersion)
            .where(m.PlanVersion.tenant_id == who.tenant_id, m.PlanVersion.status == "published")
            .values(status="superseded")
        )
    if action == "approve":
        row.approved_by = who.user_id
    row.status, row.etag = target, row.etag + 1
    row.updated_at = await session.scalar(select(func.now()))  # type: ignore[assignment]
    audit.record(session, who, f"plan.{action}", "plan", str(row.id), reason,
                 {"status": before}, {"status": target})  # fmt: skip
    await session.commit()
    return row


async def current(session: AsyncSession, tenant_id: UUID) -> m.PlanVersion | None:
    """The published plan, or the newest version while none is published."""
    rank = (m.PlanVersion.status == "published").desc()
    return await session.scalar(
        select(m.PlanVersion)
        .where(m.PlanVersion.tenant_id == tenant_id)
        .order_by(rank, m.PlanVersion.created_at.desc())
        .limit(1)
    )


async def is_demo(session: AsyncSession, tenant_id: UUID) -> bool:
    name = await session.scalar(select(m.Tenant.name).where(m.Tenant.id == tenant_id))
    return name == TENANT
