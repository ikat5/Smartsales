"""Who is asking, and which rows they may see. Every tenant query goes through `scoped`."""

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import Select, select

from smartsales_api.db import models as m


@dataclass(frozen=True)
class Principal:
    user_id: UUID
    tenant_id: UUID
    name: str
    roles: tuple[str, ...]
    permissions: frozenset[str]
    territory_ids: frozenset[UUID] | None  # None = every territory of the tenant


class Forbidden(Exception):
    pass


def territory_scope(roles: list[str], assigned: list[UUID]) -> frozenset[UUID] | None:
    """Assigned territories limit anyone. With none, a salesman sees nothing, others see all."""
    if assigned:
        return frozenset(assigned)
    return frozenset() if set(roles) <= {"salesman"} else None


# Not tied to a territory: visible to every signed-in user of the tenant (permissions still apply).
TENANT_WIDE = (m.Product, m.Distributor, m.Depot, m.PlanVersion)


def scoped[T: m.TenantRow](model: type[T], who: Principal) -> Select[T]:
    stmt = select(model).where(model.tenant_id == who.tenant_id)
    ids = who.territory_ids
    if ids is None or model in TENANT_WIDE:
        return stmt
    shops = select(m.TerritoryShop.shop_id).where(m.TerritoryShop.territory_id.in_(ids))
    if model is m.Territory:
        return stmt.where(m.Territory.id.in_(ids))
    if model is m.TerritoryShop:
        return stmt.where(m.TerritoryShop.territory_id.in_(ids))
    if model is m.Shop:
        return stmt.where(m.Shop.id.in_(shops))
    if model is m.Target:
        return stmt.where(m.Target.shop_id.in_(shops))
    if model is m.Beat:
        return stmt.where(m.Beat.territory_id.in_(ids))
    if model is m.BeatVisit:
        beats = select(m.Beat.id).where(m.Beat.territory_id.in_(ids))
        return stmt.where(m.BeatVisit.beat_id.in_(beats))
    if model is m.Salesman:
        return stmt.where(m.Salesman.user_id == who.user_id)
    if model is m.Job:
        return stmt.where(m.Job.created_by == who.user_id)
    # Default deny: a table with no territory rule is closed to territory-limited users.
    raise Forbidden(model.__tablename__)
