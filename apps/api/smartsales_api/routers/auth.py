from typing import Annotated

from fastapi import APIRouter, Cookie, HTTPException, Response

from smartsales_api.db import models as m
from smartsales_api.deps import PrincipalDep, SessionDep, SettingsDep
from smartsales_api.schemas.auth import AccessToken, LoginRequest, LoginResult, TenantOut, UserOut
from smartsales_api.schemas.common import PROBLEMS
from smartsales_api.schemas.views import ProfileUpdate
from smartsales_api.security import tokens
from smartsales_api.security.scope import Principal
from smartsales_api.services import auth

router = APIRouter(prefix="/auth", tags=["auth"], responses=PROBLEMS)

COOKIE = "refresh_token"
PATH = "/api/v1/auth"
RefreshCookie = Annotated[str | None, Cookie(alias=COOKIE)]


def _session_cookie(response: Response, refresh: str, secure: bool) -> None:
    response.set_cookie(
        COOKIE,
        refresh,
        max_age=tokens.REFRESH_DAYS * 86400,
        path=PATH,
        httponly=True,
        secure=secure,
        samesite="lax",
    )


@router.post("/login")
async def login(
    body: LoginRequest, response: Response, session: SessionDep, settings: SettingsDep
) -> LoginResult:
    try:
        user, tenant, refresh = await auth.login(session, body.email, body.password)
    except auth.AuthError as exc:
        raise HTTPException(401, str(exc)) from None
    _session_cookie(response, refresh, settings.cookie_secure)
    return LoginResult(
        access_token=tokens.issue_access(user.id, settings.jwt_secret.get_secret_value()),
        expires_in=tokens.ACCESS_MINUTES * 60,
        tenants=[TenantOut.model_validate(tenant)],
    )


@router.post("/refresh")
async def refresh(
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    refresh_token: RefreshCookie = None,
) -> AccessToken:
    try:
        if not refresh_token:
            raise auth.AuthError("Sign in again.")
        user, rotated = await auth.rotate(session, refresh_token)
    except auth.AuthError as exc:
        raise HTTPException(401, str(exc)) from None
    _session_cookie(response, rotated, settings.cookie_secure)
    return AccessToken(
        access_token=tokens.issue_access(user.id, settings.jwt_secret.get_secret_value()),
        expires_in=tokens.ACCESS_MINUTES * 60,
    )


@router.post("/logout", status_code=204)
async def logout(
    response: Response, session: SessionDep, refresh_token: RefreshCookie = None
) -> None:
    if refresh_token:
        await auth.logout(session, refresh_token)
    response.delete_cookie(COOKIE, path=PATH)


def _user_out(user: m.User, tenant: m.Tenant, who: Principal) -> UserOut:
    return UserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        tenant_id=user.tenant_id,
        tenant=TenantOut.model_validate(tenant),
        roles=list(who.roles),
        permissions=sorted(who.permissions),
        territory_scope="all" if who.territory_ids is None else sorted(who.territory_ids),
        locale=user.locale,
        digit_pref=user.digit_pref,
    )


@router.get("/me")
async def me(who: PrincipalDep, session: SessionDep) -> UserOut:
    user, tenant = await auth.profile(session, who)
    return _user_out(user, tenant, who)


@router.patch("/me")
async def update_me(body: ProfileUpdate, who: PrincipalDep, session: SessionDep) -> UserOut:
    """Language and digit preference of the signed-in user."""
    user, tenant = await auth.profile(session, who)
    if body.locale:
        user.locale = body.locale
    if body.digit_pref:
        user.digit_pref = body.digit_pref
    await session.commit()
    return _user_out(user, tenant, who)
