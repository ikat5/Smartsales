"""Auth and tenancy (Phase 3): scrypt password hashes, HS256 JWTs, and the dependencies every company route uses.

Tenancy rule: a company route gets its company id only from `company` / `writable_company` below.
A company_user is pinned to their own company; an admin must name the company with `?company_id=`.
"""
import base64
import hashlib
import hmac
import os
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text

from app.config import get_settings
from app.db import get_engine

ROLES = ("admin", "company_user")
DEMO_SLUG = "demo"
TOKEN_HOURS = 8
MIN_PASSWORD = 10
_SCRYPT = dict(n=2**14, r=8, p=1)
# shortcut: role/company lookups are cached in-process for this many seconds (a Neon round trip from the laptop
# costs 0.3-0.7 s per request). A changed or deleted user takes effect within this window; clear_auth_cache()
# drops it at once in this process. Use 0 to look up on every request.
AUTH_CACHE_SECONDS = float(os.environ.get("AUTH_CACHE_SECONDS", "30"))
_AUTH_CACHE: dict = {}


def clear_auth_cache() -> None:
    _AUTH_CACHE.clear()


def _cached(key, load):
    hit = _AUTH_CACHE.get(key)
    if hit and time.monotonic() - hit[0] < AUTH_CACHE_SECONDS:
        return hit[1]
    value = load()
    _AUTH_CACHE[key] = (time.monotonic(), value)
    return value


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return "scrypt$%d$%d$%d$%s$%s" % (_SCRYPT["n"], _SCRYPT["r"], _SCRYPT["p"],
                                      base64.b64encode(salt).decode(), base64.b64encode(digest).decode())


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, digest = stored.split("$")
    except ValueError:  # unusable hash, e.g. the passwordless demo user
        return False
    if algo != "scrypt":
        return False
    got = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p))
    return hmac.compare_digest(got, base64.b64decode(digest))


def _secret() -> str:
    s = get_settings().jwt_secret
    if not s or len(s) < 32:
        raise HTTPException(503, "JWT_SECRET is missing from .env (or shorter than 32 characters).")
    return s


def issue_token(user_id: UUID, role: str) -> str:
    now = datetime.now(timezone.utc)
    claims = {"sub": str(user_id), "role": role, "iat": now, "exp": now + timedelta(hours=TOKEN_HOURS)}
    return jwt.encode(claims, _secret(), algorithm="HS256")


@dataclass(frozen=True)
class Principal:
    user_id: UUID
    email: str
    role: str
    company_id: UUID | None
    company_slug: str | None


_bearer = HTTPBearer(auto_error=False)


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> Principal:
    unauth = HTTPException(401, "Sign in first.", headers={"WWW-Authenticate": "Bearer"})
    if cred is None:
        raise unauth
    try:
        claims = jwt.decode(cred.credentials, _secret(), algorithms=["HS256"], options={"require": ["exp", "sub"]})
        user_id = UUID(claims["sub"])
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(401, "Invalid or expired token.", headers={"WWW-Authenticate": "Bearer"})
    # Role and company come from the DB, not the token, so a changed or deleted user takes effect at once.
    def load():
        with get_engine().connect() as c:
            return c.execute(text("""select u.id, u.email, u.role, u.company_id, co.slug from users u
                                     left join companies co on co.id = u.company_id where u.id = :id"""),
                             {"id": user_id}).first()

    u = _cached(("user", user_id), load)
    if u is None:
        raise unauth
    return Principal(u.id, u.email, u.role, u.company_id, u.slug)


def require_admin(p: Principal = Depends(current_user)) -> Principal:
    if p.role != "admin":
        raise HTTPException(403, "Admins only.")
    return p


def scope(p: Principal = Depends(current_user),
          company_id: UUID | None = Query(None, description="Admins only: the company to act on.")) -> UUID | None:
    """The company a request may see. None means an admin looking at platform-level rows only."""
    if p.role == "admin":
        return company_id
    if company_id not in (None, p.company_id):
        raise HTTPException(403, "You can only see your own company.")
    return p.company_id


@dataclass(frozen=True)
class CompanyCtx:
    id: UUID
    slug: str
    principal: Principal

    @property
    def is_demo(self) -> bool:
        return self.slug == DEMO_SLUG


def company(p: Principal = Depends(current_user), cid: UUID | None = Depends(scope)) -> CompanyCtx:
    if cid is None:
        raise HTTPException(400, "Admins must pass company_id.")
    if cid == p.company_id:  # slug already loaded with the user
        return CompanyCtx(cid, p.company_slug, p)
    def load():
        with get_engine().connect() as c:
            return c.execute(text("select slug from companies where id = :id"), {"id": cid}).scalar()

    slug = _cached(("company", cid), load)
    if slug is None:
        raise HTTPException(404, "Company not found.")
    return CompanyCtx(cid, slug, p)


def writable_company(c: CompanyCtx = Depends(company)) -> CompanyCtx:
    if c.is_demo and c.principal.role != "admin":
        raise HTTPException(403, "The demo company is read-only. Ask an admin for your own company to add data.")
    return c


def create_user(conn, email: str, password: str, role: str, company_id: UUID | None) -> UUID:
    if role not in ROLES:
        raise ValueError(f"role must be one of {ROLES}")
    if role == "company_user" and company_id is None:
        raise ValueError("a company_user needs a company")
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"password must have at least {MIN_PASSWORD} characters")
    return conn.execute(text("""insert into users (id, company_id, email, password_hash, role)
                                values (gen_random_uuid(), :cid, lower(:email), :h, :role) returning id"""),
                        dict(cid=company_id, email=email, h=hash_password(password), role=role)).scalar()
