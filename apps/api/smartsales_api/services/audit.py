"""Writing and reading the append-only audit log."""

from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.db import models as m
from smartsales_api.security.scope import Principal


def record(
    session: AsyncSession,
    who: Principal,
    action: str,
    entity_type: str,
    entity_id: str,
    reason: str | None = None,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> None:
    """Add an entry to the caller's transaction."""
    session.add(
        m.AuditLog(
            tenant_id=who.tenant_id, actor_id=who.user_id, actor_name=who.name,
            actor_role=",".join(who.roles), action=action, entity_type=entity_type,
            entity_id=entity_id, reason=reason, before=before, after=after,
        )
    )  # fmt: skip


async def page(
    session: AsyncSession,
    tenant_id: UUID,
    number: int,
    size: int,
    entity_type: str | None = None,
    entity_id: str | None = None,
    action: str | None = None,
) -> tuple[list[m.AuditLog], int]:
    stmt = select(m.AuditLog).where(m.AuditLog.tenant_id == tenant_id)
    if entity_type:
        stmt = stmt.where(m.AuditLog.entity_type == entity_type)
    if entity_id:
        stmt = stmt.where(m.AuditLog.entity_id == entity_id)
    if action:
        stmt = stmt.where(m.AuditLog.action == action)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = await session.scalars(
        stmt.order_by(m.AuditLog.at.desc(), m.AuditLog.id.desc())
        .offset((number - 1) * size)
        .limit(size)
    )
    return list(rows), total or 0
