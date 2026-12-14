from typing import Literal
from uuid import UUID

from pydantic import Field

from smartsales_api.schemas.common import Schema


class LoginRequest(Schema):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=256)  # bound the Argon2 work


class TenantOut(Schema):
    id: UUID
    name: str
    plan: str
    locale: str


class AccessToken(Schema):
    access_token: str
    expires_in: int


class LoginResult(AccessToken):
    tenants: list[TenantOut]


class UserOut(Schema):
    id: UUID
    name: str
    email: str
    tenant_id: UUID
    tenant: TenantOut
    roles: list[str]
    permissions: list[str]
    territory_scope: list[UUID] | Literal["all"]
    locale: str
    digit_pref: str
