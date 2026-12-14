import logging
from collections.abc import AsyncIterator, Callable
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales_api.security.scope import Principal
from smartsales_api.security.tokens import read_access
from smartsales_api.services.auth import principal_for
from smartsales_api.settings import Settings, get_settings

log = logging.getLogger(__name__)

SettingsDep = Annotated[Settings, Depends(get_settings)]


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    async with request.app.state.sessions() as session:
        yield session


SessionDep = Annotated[AsyncSession, Depends(get_session)]
_bearer = HTTPBearer(auto_error=False)


async def get_principal(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    session: SessionDep,
    settings: SettingsDep,
) -> Principal:
    user_id = (
        read_access(credentials.credentials, settings.jwt_secret.get_secret_value())
        if credentials
        else None
    )
    # The user is read on every request, so deactivation and scope changes apply at once.
    who = await principal_for(session, user_id) if user_id else None
    if who is None:
        raise HTTPException(401, "Sign in again.", headers={"WWW-Authenticate": "Bearer"})
    return who


PrincipalDep = Annotated[Principal, Depends(get_principal)]


def require(permission: str) -> Callable[[Principal], Principal]:
    def check(who: PrincipalDep) -> Principal:
        if permission not in who.permissions:
            raise HTTPException(403, f"This needs the permission {permission}.")
        return who

    return check


async def database_ok(request: Request) -> bool:
    try:
        async with request.app.state.engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception as exc:  # any driver or network failure means "not ready"
        # Type only: driver messages can contain the connection string.
        log.warning("database check failed: %s", type(exc).__name__)
        return False
    return True


def models_loaded(settings: SettingsDep) -> bool:
    # shortcut: a manifest on disk counts as loaded; B10 should check the model registry instead.
    return any(settings.models_dir.glob("*/*/manifest.json"))
