from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.db import models as m
from smartsales_api.security import tokens
from smartsales_api.security.permissions import permissions_for
from smartsales_api.security.scope import Principal, territory_scope


class AuthError(Exception):
    pass


async def principal_for(session: AsyncSession, user_id: UUID) -> Principal | None:
    user = await session.get(m.User, user_id)
    if user is None or not user.is_active:
        return None
    assigned = await session.scalars(
        select(m.UserTerritoryScope.territory_id).where(
            m.UserTerritoryScope.user_id == user.id,
            m.UserTerritoryScope.tenant_id == user.tenant_id,
        )
    )
    return Principal(
        user_id=user.id,
        tenant_id=user.tenant_id,
        name=user.name,
        roles=tuple(user.roles),
        permissions=permissions_for(user.roles),
        territory_ids=territory_scope(user.roles, list(assigned)),
    )


async def _issue_refresh(session: AsyncSession, user: m.User, family: UUID) -> str:
    token, digest = tokens.new_refresh()
    session.add(
        m.RefreshToken(
            tenant_id=user.tenant_id,
            user_id=user.id,
            family_id=family,
            token_hash=digest,
            expires_at=datetime.now(UTC) + timedelta(days=tokens.REFRESH_DAYS),
        )
    )
    return token


async def login(session: AsyncSession, email: str, password: str) -> tuple[m.User, m.Tenant, str]:
    """(user, tenant, refresh token)."""
    user = await session.scalar(select(m.User).where(m.User.email == email.strip().lower()))
    ok = tokens.verify_password(password, user.password_hash if user else None)
    if user is None or not ok or not user.is_active:
        raise AuthError("Email or password is wrong.")
    tenant = await session.get_one(m.Tenant, user.tenant_id)
    refresh = await _issue_refresh(session, user, uuid4())
    await session.commit()
    return user, tenant, refresh


async def _revoke_family(session: AsyncSession, family: UUID) -> None:
    await session.execute(
        update(m.RefreshToken)
        .where(m.RefreshToken.family_id == family, m.RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )


async def profile(session: AsyncSession, who: Principal) -> tuple[m.User, m.Tenant]:
    return (
        await session.get_one(m.User, who.user_id),
        await session.get_one(m.Tenant, who.tenant_id),
    )


# shortcut: two tabs refreshing at once look like theft and sign the user out; the frontend
# must share one refresh call (check in B10).
async def rotate(session: AsyncSession, token: str) -> tuple[m.User, str]:
    row = await session.scalar(
        select(m.RefreshToken)
        .where(m.RefreshToken.token_hash == tokens.hash_refresh(token))
        .with_for_update()
    )
    if row is None or row.revoked_at or row.expires_at < datetime.now(UTC):
        raise AuthError("Sign in again.")
    if row.used_at:  # a rotated token came back: assume it was stolen
        await _revoke_family(session, row.family_id)
        await session.commit()
        raise AuthError("Sign in again.")
    user = await session.get_one(m.User, row.user_id)
    if not user.is_active:
        raise AuthError("Sign in again.")
    row.used_at = datetime.now(UTC)
    refresh = await _issue_refresh(session, user, row.family_id)
    await session.commit()
    return user, refresh


async def logout(session: AsyncSession, token: str) -> None:
    family = await session.scalar(
        select(m.RefreshToken.family_id).where(
            m.RefreshToken.token_hash == tokens.hash_refresh(token)
        )
    )
    if family:
        await _revoke_family(session, family)
        await session.commit()
