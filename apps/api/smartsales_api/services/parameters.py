"""The tenant's parameter table as plain numbers, for the planning pipelines."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.db import models as m

TENANT = "Kohinoor Demo"


async def numbers(session: AsyncSession, tenant_id: Any) -> dict[str, float]:
    """key -> value for every numeric parameter of the tenant."""
    rows = await session.execute(
        select(m.Parameter.key, m.Parameter.value).where(m.Parameter.tenant_id == tenant_id)
    )
    return {
        key: float(value["v"]) for key, value in rows.all() if isinstance(value["v"], int | float)
    }


async def demo_tenant(session: AsyncSession) -> Any:
    return await session.scalar(select(m.Tenant.id).where(m.Tenant.name == TENANT))
